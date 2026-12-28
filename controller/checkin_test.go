package controller

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCheckinTopUpRequirement(t *testing.T) {
	require.NoError(t, i18n.Init())
	setting := operation_setting.GetCheckinSetting()
	previous, options := *setting, common.OptionMap
	t.Cleanup(func() { *setting, common.OptionMap = previous, options })
	for _, tc := range []struct {
		name       string
		restricted bool
		balance    int
		order      *model.TopUp
		code       *model.Redemption
		campaign   bool
		cleanup    bool
		allowed    bool
	}{
		{name: "unrestricted without history", allowed: true},
		{name: "gift balance only", restricted: true, balance: 1000000},
		{name: "campaign only", restricted: true, balance: 500, campaign: true},
		{name: "pending payment", restricted: true, order: &model.TopUp{Status: common.TopUpStatusPending, Amount: 10, Money: 10}},
		{name: "subscription purchase", restricted: true, order: &model.TopUp{Status: common.TopUpStatusSuccess, Money: 10}},
		{name: "zero payment", restricted: true, order: &model.TopUp{Status: common.TopUpStatusSuccess, Amount: 10}},
		{name: "old successful payment with spent balance", restricted: true, order: &model.TopUp{Status: common.TopUpStatusSuccess, Amount: 1, Money: 1, CreateTime: 1}, allowed: true},
		{name: "code creator is not redeemer", restricted: true, code: &model.Redemption{UserId: 1, UsedUserId: 2, Status: common.RedemptionCodeStatusUsed}},
		{name: "regular code with spent balance", restricted: true, code: &model.Redemption{UsedUserId: 1, Status: common.RedemptionCodeStatusUsed}, allowed: true},
		{name: "regular code after cleanup", restricted: true, code: &model.Redemption{UsedUserId: 1, Status: common.RedemptionCodeStatusUsed}, cleanup: true, allowed: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := setupManageUserTestDB(t)
			require.NoError(t, db.AutoMigrate(&model.Option{}, &model.Checkin{}, &model.TopUp{}, &model.Redemption{}, &model.MarketingCodeRecord{}))
			common.OptionMap = make(map[string]string)
			*setting = operation_setting.CheckinSetting{Enabled: true, MinQuota: 7, MaxQuota: 7}
			require.NoError(t, model.UpdateOption("checkin_setting.require_topup", strconv.FormatBool(tc.restricted)))
			user := model.User{Id: 1, Username: "member", Quota: tc.balance}
			require.NoError(t, db.Create(&user).Error)
			if tc.order != nil {
				tc.order.UserId = user.Id
				require.NoError(t, db.Create(tc.order).Error)
			}
			if tc.code != nil {
				require.NoError(t, db.Create(tc.code).Error)
			}
			if tc.cleanup {
				n, err := model.DeleteInvalidRedemptions()
				require.NoError(t, err)
				require.Equal(t, int64(1), n)
			}
			if tc.campaign {
				require.NoError(t, db.Create(&model.MarketingCodeRecord{CampaignID: 1, UserID: user.Id, Quota: tc.balance}).Error)
				model.RecordLog(user.Id, model.LogTypeTopup, "通过营销兑换码充值")
			}
			request := func(method string, handler gin.HandlerFunc, reply any) {
				t.Helper()
				rec := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(rec)
				c.Request = httptest.NewRequest(method, "/api/user/checkin", nil)
				c.Request.Header.Set("Accept-Language", "zh-CN")
				c.Set("id", user.Id)
				handler(c)
				require.Equal(t, http.StatusOK, rec.Code)
				require.NoError(t, common.Unmarshal(rec.Body.Bytes(), reply))
			}
			var status struct {
				Success bool
				Data    struct {
					TopUpRequired *bool `json:"topup_required"`
				}
			}
			request(http.MethodGet, GetCheckinStatus, &status)
			require.True(t, status.Success)
			require.NotNil(t, status.Data.TopUpRequired)
			assert.Equal(t, !tc.allowed, *status.Data.TopUpRequired)

			var response struct {
				Success bool
				Message string
			}
			request(http.MethodPost, DoCheckin, &response)
			assert.Equal(t, tc.allowed, response.Success)
			checked, err := model.HasCheckedInToday(user.Id)
			require.NoError(t, err)
			assert.Equal(t, tc.allowed, checked)
			require.NoError(t, db.First(&user, user.Id).Error)
			if tc.allowed {
				assert.Equal(t, tc.balance+7, user.Quota)
			} else {
				assert.Contains(t, response.Message, "充值")
				assert.Equal(t, tc.balance, user.Quota)
			}
		})
	}
}
