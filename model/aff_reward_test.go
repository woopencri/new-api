package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupAffRewardTest(t *testing.T) (inviter *User, invitee *User) {
	t.Helper()
	truncateTables(t)
	payment := operation_setting.GetPaymentSetting()
	rates := operation_setting.GetQuotaSetting()
	oldPayment, oldRates, oldUnit := *payment, *rates, common.QuotaPerUnit
	t.Cleanup(func() { *payment, *rates, common.QuotaPerUnit = oldPayment, oldRates, oldUnit })
	payment.ComplianceConfirmed = true
	payment.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	common.QuotaPerUnit = 1000
	inviter = &User{Username: "aff-inviter", AffCode: "INV1"}
	require.NoError(t, DB.Create(inviter).Error)
	invitee = &User{Username: "aff-invitee", AffCode: "INV2", InviterId: inviter.Id, AffPendingReward: true}
	require.NoError(t, DB.Create(invitee).Error)
	return inviter, invitee
}

func TestAffiliateRewardsAcrossProvidersAndRetries(t *testing.T) {
	inviter, invitee := setupAffRewardTest(t)
	orders := []TopUp{
		{TradeNo: "stripe", PaymentProvider: PaymentProviderStripe, Amount: 10, Money: 2},
		{TradeNo: "epay", PaymentProvider: PaymentProviderEpay, Amount: 1},
		{TradeNo: "creem", PaymentProvider: PaymentProviderCreem, Amount: 3010},
		{TradeNo: "waffo", PaymentProvider: PaymentProviderWaffo, Amount: 4},
		{TradeNo: "pancake", PaymentProvider: PaymentProviderWaffoPancake, Amount: 5},
		{TradeNo: "manual", PaymentProvider: PaymentProviderCreem, Amount: 6000},
	}
	for i := range orders {
		orders[i].UserId = invitee.Id
		orders[i].Status = common.TopUpStatusPending
	}
	require.NoError(t, DB.Create(&orders).Error)
	require.NoError(t, RechargeEpay("epay", "alipay", ""))
	require.NoError(t, RechargeEpay("epay", "alipay", ""))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 100, inviter.AffQuota)
	require.NoError(t, Recharge("stripe", "cus_1", ""))
	require.NoError(t, RechargeCreem("creem", "aff@example.com", "", ""))
	require.NoError(t, RechargeWaffo("waffo", ""))
	require.NoError(t, RechargeWaffoPancake("pancake"))
	require.NoError(t, ManualCompleteTopUp("manual", ""))
	require.NoError(t, ManualCompleteTopUp("manual", ""))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	require.NoError(t, DB.First(invitee, invitee.Id).Error)
	assert.Equal(t, 1, inviter.AffCount)
	assert.Equal(t, 1101, inviter.AffQuota)
	assert.Equal(t, 1101, inviter.AffHistoryQuota)
	assert.Zero(t, inviter.Quota)
	assert.Equal(t, 21010, invitee.Quota)
	assert.Equal(t, 6, invitee.AffRebateCount)
	assert.False(t, invitee.AffPendingReward)
	assert.Equal(t, "aff@example.com", invitee.Email)
	assert.Equal(t, "cus_1", invitee.StripeCustomer)
	epay := GetTopUpByTradeNo("epay")
	require.NotNil(t, epay)
	assert.Equal(t, "alipay", epay.PaymentMethod)
	require.NoError(t, inviter.TransferAffQuotaToQuota(1000))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 1000, inviter.Quota)
	assert.Equal(t, 101, inviter.AffQuota)
	assert.Equal(t, 1101, inviter.AffHistoryQuota)
}

func TestAffiliateFirstPaymentExcludesRedemptionsAndSubscriptions(t *testing.T) {
	inviter, invitee := setupAffRewardTest(t)
	require.NoError(t, DB.AutoMigrate(&Redemption{}))
	code := Redemption{Key: "affiliate-redemption", Quota: 500}
	require.NoError(t, code.Insert())
	t.Cleanup(func() { require.NoError(t, DB.Unscoped().Delete(&code).Error) })
	_, err := Redeem(code.Key, invitee.Id)
	require.NoError(t, err)
	require.NoError(t, DB.First(invitee, invitee.Id).Error)
	assert.True(t, invitee.AffPendingReward)
	assert.Zero(t, invitee.AffRebateCount)
	require.NoError(t, DB.Create(&TopUp{TradeNo: "plan", UserId: invitee.Id, Money: 50, Status: common.TopUpStatusSuccess}).Error)
	require.NoError(t, DB.Create(&TopUp{TradeNo: "failed", UserId: invitee.Id, Amount: 10, Status: common.TopUpStatusFailed}).Error)
	operation_setting.GetQuotaSetting().AffFirstTopUpPercent = 12.5
	operation_setting.GetQuotaSetting().AffRepeatTopUpPercent = 0
	insertTopUpForPaymentGuardTest(t, "first", invitee.Id, PaymentProviderEpay)
	insertTopUpForPaymentGuardTest(t, "next", invitee.Id, PaymentProviderEpay)
	require.NoError(t, ManualCompleteTopUp("first", ""))
	require.NoError(t, ManualCompleteTopUp("next", ""))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 250, inviter.AffQuota)
	assert.Equal(t, 1, inviter.AffCount)
}

func TestAffiliateRewardUsesPaymentHistory(t *testing.T) {
	for _, tc := range []struct {
		name            string
		historicalCount int
		previousPayment bool
		want            int
	}{
		{"legacy codes only", 2, false, 200},
		{"past old cap", 3, true, 100},
		{"preexisting recharge without rebate", 0, true, 100},
	} {
		t.Run(tc.name, func(t *testing.T) {
			inviter, invitee := setupAffRewardTest(t)
			if tc.historicalCount > 0 {
				require.NoError(t, DB.Model(invitee).Update("aff_rebate_count", tc.historicalCount).Error)
				require.NoError(t, DB.Model(inviter).Update("aff_count", 1).Error)
			}
			if tc.previousPayment {
				require.NoError(t, DB.Create(&TopUp{TradeNo: "historical", UserId: invitee.Id, Amount: 1, Status: common.TopUpStatusSuccess, CreateTime: 1}).Error)
			}
			insertTopUpForPaymentGuardTest(t, "new", invitee.Id, PaymentProviderEpay)
			require.NoError(t, ManualCompleteTopUp("new", ""))
			require.NoError(t, DB.First(inviter, inviter.Id).Error)
			assert.Equal(t, tc.want, inviter.AffQuota)
			assert.Equal(t, 1, inviter.AffCount)
		})
	}
}

func TestAffiliateZeroFirstRateDoesNotDeferFirstPayment(t *testing.T) {
	inviter, invitee := setupAffRewardTest(t)
	rates := operation_setting.GetQuotaSetting()
	rates.AffFirstTopUpPercent = 0
	insertTopUpForPaymentGuardTest(t, "first", invitee.Id, PaymentProviderEpay)
	require.NoError(t, ManualCompleteTopUp("first", ""))
	rates.AffFirstTopUpPercent = 10
	rates.AffRepeatTopUpPercent = 3.25
	insertTopUpForPaymentGuardTest(t, "next", invitee.Id, PaymentProviderEpay)
	require.NoError(t, ManualCompleteTopUp("next", ""))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 65, inviter.AffQuota)
	assert.Equal(t, 1, inviter.AffCount)
}

func TestAffiliateRewardRequiresComplianceAndInviter(t *testing.T) {
	inviter, invitee := setupAffRewardTest(t)
	operation_setting.GetPaymentSetting().ComplianceConfirmed = false
	insertTopUpForPaymentGuardTest(t, "locked", invitee.Id, PaymentProviderEpay)
	require.NoError(t, ManualCompleteTopUp("locked", ""))
	operation_setting.GetPaymentSetting().ComplianceConfirmed = true
	require.NoError(t, DB.Model(invitee).Update("inviter_id", 0).Error)
	insertTopUpForPaymentGuardTest(t, "uninvited", invitee.Id, PaymentProviderEpay)
	require.NoError(t, ManualCompleteTopUp("uninvited", ""))
	require.NoError(t, DB.First(invitee, invitee.Id).Error)
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 4000, invitee.Quota)
	assert.True(t, invitee.AffPendingReward)
	assert.Zero(t, invitee.AffRebateCount)
	assert.Zero(t, inviter.AffQuota)
	assert.Zero(t, inviter.AffCount)
}

func TestAffiliateFailedSettlementLeavesOrderRetryable(t *testing.T) {
	inviter, invitee := setupAffRewardTest(t)
	insertTopUpForPaymentGuardTest(t, "retry", invitee.Id, PaymentProviderEpay)
	rates := operation_setting.GetQuotaSetting()
	rates.AffFirstTopUpPercent = -1
	require.Error(t, RechargeEpay("retry", "alipay", ""))
	order := GetTopUpByTradeNo("retry")
	require.NotNil(t, order)
	assert.Equal(t, common.TopUpStatusPending, order.Status)
	require.NoError(t, DB.First(invitee, invitee.Id).Error)
	assert.Zero(t, invitee.Quota)
	rates.AffFirstTopUpPercent = 10
	require.NoError(t, RechargeEpay("retry", "alipay", ""))
	require.NoError(t, DB.First(inviter, inviter.Id).Error)
	assert.Equal(t, 200, inviter.AffQuota)
}

func TestAffiliateUpgradePreservesAccumulatedRewards(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	conn, err := db.DB()
	require.NoError(t, err)
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { require.NoError(t, conn.Close()) })
	type legacyUser struct {
		AccessToken     *string `gorm:"type:char(32);column:access_token;uniqueIndex"`
		Id              int
		Username        string
		Password        string `gorm:"not null"`
		AffCode         string `gorm:"type:varchar(32);column:aff_code;uniqueIndex"`
		AffQuota        int    `gorm:"type:int;default:0;column:aff_quota"`
		AffHistoryQuota int    `gorm:"type:int;default:0;column:aff_history"`
		Quota           int    `gorm:"type:int;default:0"`
	}
	require.NoError(t, db.Table("users").AutoMigrate(&legacyUser{}))
	old := legacyUser{Username: "existing", AffCode: "existing-code", AffQuota: 1500, AffHistoryQuota: common.MaxQuota - 1, Quota: 1000}
	require.NoError(t, db.Table("users").Create(&old).Error)
	require.NoError(t, db.AutoMigrate(&User{}))
	var user User
	require.NoError(t, db.First(&user, old.Id).Error)
	assert.Equal(t, old.AffCode, user.AffCode)
	assert.Equal(t, old.AffQuota, user.AffQuota)
	assert.Equal(t, old.AffHistoryQuota, user.AffHistoryQuota)
	assert.Equal(t, old.Quota, user.Quota)
}
