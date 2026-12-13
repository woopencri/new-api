package controller

import (
	"bytes"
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

func TestAffiliateRatesFromQuotaSettingsToWallet(t *testing.T) {
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Option{}))
	rates := operation_setting.GetQuotaSetting()
	payment := operation_setting.GetPaymentSetting()
	oldMap, oldRates, oldPayment := common.OptionMap, *rates, *payment
	t.Cleanup(func() { common.OptionMap, *rates, *payment = oldMap, oldRates, oldPayment })
	common.OptionMap = make(map[string]string)
	payment.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	for _, tc := range []struct {
		key                string
		value              any
		confirmed, success bool
	}{
		{"quota_setting.aff_first_topup_percent", 12.5, true, true},
		{"quota_setting.aff_repeat_topup_percent", 0, false, true},
		{"quota_setting.aff_repeat_topup_percent", 5, false, false},
		{"quota_setting.aff_first_topup_percent", "NaN", true, false},
		{"quota_setting.aff_first_topup_percent", -1, true, false},
		{"quota_setting.aff_repeat_topup_percent", 100.1, true, false},
		{"QuotaForInviter", 100, true, false},
		{"QuotaForInvitee", 100, true, false},
	} {
		payment.ComplianceConfirmed = tc.confirmed
		body, err := common.Marshal(OptionUpdateRequest{Key: tc.key, Value: tc.value})
		require.NoError(t, err)
		response := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(response)
		c.Request = httptest.NewRequest(http.MethodPut, "/api/option/", bytes.NewReader(body))
		UpdateOption(c)
		var result struct {
			Success bool `json:"success"`
		}
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &result))
		assert.Equal(t, tc.success, result.Success, "%s=%v: %s", tc.key, tc.value, response.Body.String())
	}
	options, err := model.AllOption()
	require.NoError(t, err)
	assert.ElementsMatch(t, []*model.Option{
		{Key: "quota_setting.aff_first_topup_percent", Value: "12.5"},
		{Key: "quota_setting.aff_repeat_topup_percent", Value: "0"},
	}, options)
	response := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(response)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/user/topup/info", nil)
	GetTopUpInfo(c)
	var wallet struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &wallet))
	assert.Equal(t, 12.5, wallet.Data["aff_first_topup_percent"])
	assert.Equal(t, 0.0, wallet.Data["aff_repeat_topup_percent"])
}
