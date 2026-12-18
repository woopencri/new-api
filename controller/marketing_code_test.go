package controller

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCampaignImportAndWalletRedemption(t *testing.T) {
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Redemption{}, &model.MarketingCode{}, &model.MarketingCodeUser{}, &model.MarketingCodeRecord{}))
	payment := operation_setting.GetPaymentSetting()
	previous := *payment
	t.Cleanup(func() { *payment = previous })
	payment.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	payment.ComplianceConfirmed = false
	// Cross both the address lookup and membership insert batch boundaries.
	users := make([]model.User, 501)
	audience := make([]string, len(users))
	for i := range users {
		name := fmt.Sprintf("campaign%d", i)
		users[i] = model.User{Username: name, Email: name + "@example.org", AffCode: name, Status: common.UserStatusEnabled}
		audience[i] = users[i].Email
	}
	require.NoError(t, db.CreateInBatches(users, 20).Error)
	request := func(handler gin.HandlerFunc, id int, body any) []byte {
		t.Helper()
		raw, err := common.Marshal(body)
		require.NoError(t, err)
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(raw))
		c.Request.Header.Set("Content-Type", "application/json")
		c.Set("id", id)
		handler(c)
		require.Equal(t, http.StatusOK, recorder.Code)
		return recorder.Body.Bytes()
	}
	input := model.MarketingCodeInput{Name: "Return", Code: "BACK-26", MaxClaims: 100, Quota: 120, ExpiresAt: common.GetTimestamp() + 86400, Audience: audience}
	var created struct {
		Success bool
		Data    model.MarketingCode
	}
	require.NoError(t, common.Unmarshal(request(CreateMarketingCode, users[0].Id, input), &created))
	require.False(t, created.Success)
	payment.ComplianceConfirmed = true
	reply := request(CreateMarketingCode, users[0].Id, input)
	require.NoError(t, common.Unmarshal(reply, &created))
	require.True(t, created.Success)
	assert.Equal(t, len(users), created.Data.AudienceSize)
	assert.NotContains(t, string(reply), "@example.org")
	last := users[len(users)-1].Id
	var result struct {
		Success bool
		Data    int
	}
	require.NoError(t, common.Unmarshal(request(TopUp, last, map[string]string{"key": "back-26"}), &result))
	require.True(t, result.Success)
	assert.Equal(t, 120, result.Data)
	require.NoError(t, common.Unmarshal(request(TopUp, last, map[string]string{"key": "BACK-26"}), &result))
	assert.False(t, result.Success)
	var user model.User
	require.NoError(t, db.First(&user, last).Error)
	assert.Equal(t, 120, user.Quota)
	var count int64
	require.NoError(t, db.Model(&model.Log{}).Where("user_id = ? AND type = ?", last, model.LogTypeTopup).Count(&count).Error)
	assert.Equal(t, int64(1), count)
}
