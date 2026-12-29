package controller

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func GetMarketingCodes(c *gin.Context) {
	page := common.GetPageQuery(c)
	if page.PageSize < 1 || page.Page < 1 || page.Page > 1_000_000 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var err error
	if c.Param("id") == "" {
		err = model.ListMarketingCodes(page)
	} else {
		id, parseErr := strconv.Atoi(c.Param("id"))
		if parseErr != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidId)
			return
		}
		err = model.ListMarketingClaims(id, page)
	}
	if err != nil {
		common.ApiErrorI18n(c, i18n.MsgOperationFailed)
		return
	}
	common.ApiSuccess(c, page)
}

func CreateMarketingCode(c *gin.Context) {
	if !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorI18n(c, i18n.MsgPaymentComplianceRequired)
		return
	}
	var input model.MarketingCodeInput
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 3<<20)
	if err := c.ShouldBindJSON(&input); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	campaign, err := model.CreateMarketingCode(input, c.GetInt("id"))
	if err != nil {
		switch {
		case errors.Is(err, model.ErrMarketingAudience):
			common.ApiErrorI18n(c, i18n.MsgMarketingAudience)
		case errors.Is(err, model.ErrMarketingConflict):
			common.ApiErrorI18n(c, i18n.MsgMarketingConflict)
		case errors.Is(err, model.ErrMarketingInvalid):
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		default:
			common.ApiErrorI18n(c, i18n.MsgCreateFailed)
		}
		return
	}
	recordManageAudit(c, "redemption.campaign_create", map[string]interface{}{"id": campaign.ID, "count": campaign.MaxClaims, "quota": logger.LogQuota(campaign.Quota), "audience_size": campaign.AudienceSize})
	common.ApiSuccess(c, campaign)
}

func SetMarketingCodeEnabled(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	var input struct {
		Enabled *bool `json:"enabled"`
	}
	if err != nil || id <= 0 || c.ShouldBindJSON(&input) != nil || input.Enabled == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if *input.Enabled && !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorI18n(c, i18n.MsgPaymentComplianceRequired)
		return
	}
	if err := model.SetMarketingCodeEnabled(id, *input.Enabled); err != nil {
		common.ApiErrorI18n(c, i18n.MsgUpdateFailed)
		return
	}
	recordManageAudit(c, "redemption.campaign_status", map[string]interface{}{"id": id, "enabled": *input.Enabled})
	common.ApiSuccess(c, nil)
}

func GetMarketingAudience(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	page := common.GetPageQuery(c)
	if err != nil || id <= 0 || page.PageSize < 1 || page.Page < 1 || page.Page > model.MaxMarketingAudience || len(c.Query("search")) > 254 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if err := model.ListMarketingAudience(id, c.Query("search"), page); err != nil {
		common.ApiErrorI18n(c, i18n.MsgOperationFailed)
		return
	}
	common.ApiSuccess(c, page)
}

func UpdateMarketingAudience(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	var input model.MarketingAudienceChange
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 3<<20)
	if err != nil || id <= 0 || c.ShouldBindJSON(&input) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if input.Action != "remove" && !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorI18n(c, i18n.MsgPaymentComplianceRequired)
		return
	}
	result, err := model.UpdateMarketingAudience(id, input)
	if err != nil {
		if errors.Is(err, model.ErrMarketingAudience) {
			common.ApiErrorI18n(c, i18n.MsgMarketingAudience)
		} else {
			common.ApiErrorI18n(c, i18n.MsgUpdateFailed)
		}
		return
	}
	recordManageAudit(c, "redemption.campaign_"+input.Action, map[string]any{"id": id, "count": result.Changed, "audience_size": result.AudienceSize})
	common.ApiSuccess(c, result)
}

func DeleteMarketingCode(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidId)
		return
	}
	if err := model.DeleteMarketingCode(id); err != nil {
		common.ApiErrorI18n(c, i18n.MsgDeleteFailed)
		return
	}
	recordManageAudit(c, "redemption.campaign_delete", map[string]any{"id": id})
	common.ApiSuccess(c, nil)
}
