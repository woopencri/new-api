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

func TestCampaignAdminEditsAndDeletesAudience(t *testing.T) {
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Redemption{}, &model.MarketingCode{}, &model.MarketingCodeUser{}, &model.MarketingCodeRecord{}))
	payment := operation_setting.GetPaymentSetting()
	previous := *payment
	t.Cleanup(func() { *payment = previous })
	payment.ComplianceConfirmed = true
	payment.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	users := []model.User{{Username: "admin", AffCode: "a", Email: "a@example.org"}, {Username: "member", AffCode: "b", Email: "b@example.org"}}
	require.NoError(t, db.Create(&users).Error)
	campaign, err := model.CreateMarketingCode(model.MarketingCodeInput{Name: "Return", Code: "BACK-26", Quota: 5, MaxClaims: 3, ExpiresAt: common.GetTimestamp() + 3600, Audience: []string{users[0].Email}}, users[0].Id)
	require.NoError(t, err)
	router := gin.New()
	router.Use(func(c *gin.Context) { c.Set("id", users[0].Id); c.Next() })
	router.GET("/:id/audience", GetMarketingAudience)
	router.POST("/:id/audience", UpdateMarketingAudience)
	router.DELETE("/:id", DeleteMarketingCode)
	request := func(method, path string, body any, success bool) []byte {
		t.Helper()
		buf, err := common.Marshal(body)
		require.NoError(t, err)
		recorder := httptest.NewRecorder()
		req := httptest.NewRequest(method, fmt.Sprintf("/%d%s", campaign.ID, path), bytes.NewReader(buf))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(recorder, req)
		require.Equal(t, http.StatusOK, recorder.Code)
		var response struct{ Success bool }
		require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
		require.Equal(t, success, response.Success)
		return recorder.Body.Bytes()
	}
	change := model.MarketingAudienceChange{Action: "add", Audience: []string{users[1].Email}}
	payment.ComplianceConfirmed = false
	request(http.MethodPost, "/audience", change, false)
	payment.ComplianceConfirmed = true
	added := request(http.MethodPost, "/audience", change, true)
	assert.Contains(t, string(added), `"audience_size":2`)
	assert.NotContains(t, string(added), users[1].Email)
	filtered := request(http.MethodGet, "/audience?search=member", nil, true)
	assert.Contains(t, string(filtered), users[1].Email)
	assert.NotContains(t, string(filtered), users[0].Email)
	assert.NotContains(t, string(filtered), "password")
	change.Action = "remove"
	request(http.MethodPost, "/audience", change, true)
	request(http.MethodDelete, "", nil, true)
	request(http.MethodGet, "/audience", nil, false)
	request(http.MethodPost, "/audience", change, false)
}
