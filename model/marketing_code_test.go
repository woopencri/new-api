package model

import (
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func marketingFixture(t *testing.T) (MarketingCodeInput, []User) {
	t.Helper()
	truncateTables(t)
	for _, table := range []any{&MarketingCode{}, &MarketingCodeUser{}, &MarketingCodeRecord{}} {
		t.Cleanup(func() { require.NoError(t, DB.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(table).Error) })
	}
	users := []User{{Username: "member1", Email: "FIRST@example.org", Quota: 5}, {Username: "member2", Email: "second@example.org"}, {Username: "outsider"}}
	for i := range users {
		users[i].AffCode = users[i].Username
	}
	require.NoError(t, DB.Create(&users).Error)
	return MarketingCodeInput{Name: "Welcome back", Code: "ComeBack-26", Quota: 70, MaxClaims: 3, ExpiresAt: common.GetTimestamp() + 3600, Audience: []string{"first@example.org", strconv.Itoa(users[0].Id), strconv.Itoa(users[1].Id)}}, users
}

func TestMarketingCodeAudienceAndClaims(t *testing.T) {
	input, users := marketingFixture(t)
	campaign, err := CreateMarketingCode(input, 1)
	require.NoError(t, err)
	assert.Equal(t, 2, campaign.AudienceSize)
	input.Code = "COMEBACK-26"
	_, err = CreateMarketingCode(input, 1)
	require.ErrorIs(t, err, ErrMarketingConflict)
	_, err = Redeem(input.Code, users[2].Id)
	require.ErrorIs(t, err, ErrRedeemFailed)
	require.NoError(t, SetMarketingCodeEnabled(campaign.ID, false))
	_, err = Redeem(input.Code, users[0].Id)
	require.Error(t, err)
	require.NoError(t, SetMarketingCodeEnabled(campaign.ID, true))
	amount, err := Redeem(" comeback-26 ", users[0].Id)
	require.NoError(t, err)
	assert.Equal(t, 70, amount)
	_, err = Redeem(input.Code, users[0].Id)
	require.Error(t, err)
	_, err = Redeem(input.Code, users[1].Id)
	require.NoError(t, err)
	var balances []int
	require.NoError(t, DB.Model(&User{}).Where("id IN ?", []int{users[0].Id, users[1].Id, users[2].Id}).Order("id").Pluck("quota", &balances).Error)
	assert.Equal(t, []int{75, 70, 0}, balances)
	page := &common.PageInfo{Page: 1, PageSize: 1}
	require.NoError(t, ListMarketingCodes(page))
	assert.Equal(t, 2, page.Items.([]MarketingCode)[0].Claimed)
	require.NoError(t, ListMarketingClaims(campaign.ID, page))
	assert.Equal(t, 2, page.Total)
	claims := page.Items.([]MarketingCodeRecord)
	require.Len(t, claims, 1)
	assert.Equal(t, users[1].Id, claims[0].UserID)
	assert.Equal(t, 70, claims[0].Quota)
}

func TestMarketingCodeRejectsInvalidSettings(t *testing.T) {
	input, users := marketingFixture(t)
	require.NoError(t, DB.Model(&users[2]).Update("email", "first@example.org").Error)
	for _, tc := range []struct {
		name   string
		mutate func(*MarketingCodeInput)
		want   error
	}{
		{"ambiguous email", func(i *MarketingCodeInput) { i.Audience = []string{"first@example.org"} }, ErrMarketingAudience},
		{"unknown member", func(i *MarketingCodeInput) { i.Audience = []string{"second@example.org", "missing@example.org"} }, ErrMarketingAudience},
		{"empty audience", func(i *MarketingCodeInput) { i.Audience = nil }, ErrMarketingAudience},
		{"conflicting audience", func(i *MarketingCodeInput) { i.AllUsers = true }, ErrMarketingAudience},
		{"ordinary key namespace", func(i *MarketingCodeInput) { i.Code = strings.Repeat("a", 32) }, ErrMarketingInvalid},
		{"negative reward", func(i *MarketingCodeInput) { i.Quota = -10 }, ErrMarketingInvalid},
		{"no slots", func(i *MarketingCodeInput) { i.MaxClaims = 0 }, ErrMarketingInvalid},
		{"expired", func(i *MarketingCodeInput) { i.ExpiresAt = common.GetTimestamp() }, ErrMarketingInvalid},
		{"inverted window", func(i *MarketingCodeInput) { i.StartsAt = i.ExpiresAt + 1 }, ErrMarketingInvalid},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := input
			tc.mutate(&in)
			_, err := CreateMarketingCode(in, 1)
			require.ErrorIs(t, err, tc.want)
		})
	}
	var count int64
	require.NoError(t, DB.Model(&MarketingCode{}).Count(&count).Error)
	assert.Zero(t, count)
}

func TestMarketingCodeWindowAndCreditRollback(t *testing.T) {
	input, users := marketingFixture(t)
	input.AllUsers = true
	input.Audience = nil
	input.MaxClaims = 1
	input.StartsAt = common.GetTimestamp() + 600
	campaign, err := CreateMarketingCode(input, 1)
	require.NoError(t, err)
	id := users[0].Id
	_, err = Redeem(input.Code, id)
	require.Error(t, err)
	require.NoError(t, DB.Model(campaign).Updates(map[string]any{"starts_at": 0, "expires_at": common.GetTimestamp() - 1}).Error)
	_, err = Redeem(input.Code, id)
	require.Error(t, err)
	require.NoError(t, DB.Model(campaign).Update("expires_at", input.ExpiresAt).Error)
	require.NoError(t, DB.Model(&users[0]).Update("quota", common.MaxQuota).Error)
	_, err = Redeem(input.Code, id)
	require.Error(t, err)
	require.NoError(t, DB.Model(&users[0]).Updates(map[string]any{"status": common.UserStatusDisabled, "quota": 0}).Error)
	_, err = Redeem(input.Code, id)
	require.Error(t, err)
	require.NoError(t, DB.Model(&users[0]).Update("status", common.UserStatusEnabled).Error)
	_, err = Redeem(input.Code, id)
	require.NoError(t, err)
	_, err = Redeem(input.Code, users[1].Id)
	require.Error(t, err)
	var n int64
	require.NoError(t, DB.Model(&MarketingCodeRecord{}).Count(&n).Error)
	assert.Equal(t, int64(1), n)
}

func TestMarketingConcurrentClaims(t *testing.T) {
	for _, sameUser := range []bool{true, false} {
		t.Run(map[bool]string{true: "same user", false: "last slot"}[sameUser], func(t *testing.T) {
			input, users := marketingFixture(t)
			if !sameUser {
				input.MaxClaims = 1
			}
			campaign, err := CreateMarketingCode(input, 1)
			require.NoError(t, err)
			start := make(chan struct{})
			results := make(chan error, 2)
			for _, u := range users[:2] {
				id := u.Id
				if sameUser {
					id = users[0].Id
				}
				go func() { <-start; _, err := Redeem(input.Code, id); results <- err }()
			}
			close(start)
			first, second := <-results, <-results
			require.NotEqual(t, first == nil, second == nil)
			var total int
			require.NoError(t, DB.Model(&User{}).Select("SUM(quota)").Where("id IN ?", []int{users[0].Id, users[1].Id}).Scan(&total).Error)
			assert.Equal(t, 75, total)
			require.NoError(t, DB.First(campaign, campaign.ID).Error)
			assert.Equal(t, 1, campaign.Claimed)
			var n int64
			require.NoError(t, DB.Model(&MarketingCodeRecord{}).Count(&n).Error)
			assert.Equal(t, int64(1), n)
		})
	}
}

func TestMarketingCodeReservesLegacyKeys(t *testing.T) {
	input, users := marketingFixture(t)
	legacy := Redemption{Key: "Legacy-26", Quota: 125}
	require.NoError(t, DB.Create(&legacy).Error)
	t.Cleanup(func() { require.NoError(t, DB.Unscoped().Delete(&legacy).Error) })
	input.Code = "LEGACY-26"
	_, err := CreateMarketingCode(input, 1)
	require.ErrorIs(t, err, ErrMarketingConflict)
	credited, err := Redeem(legacy.Key, users[0].Id)
	require.NoError(t, err)
	assert.Equal(t, 125, credited)
}
