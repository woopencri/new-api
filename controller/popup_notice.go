package controller

import (
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func UpdateNoticeSettings(c *gin.Context) {
	var req struct {
		Notice             *string `json:"Notice"`
		PopupNoticeEnabled *bool   `json:"PopupNoticeEnabled"`
		PopupNoticeSync    *bool   `json:"PopupNoticeSync"`
		PopupNoticeContent *string `json:"PopupNoticeContent"`
	}
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || req.Notice == nil ||
		req.PopupNoticeEnabled == nil || req.PopupNoticeSync == nil || req.PopupNoticeContent == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	err := model.UpdateOptionsBulk(map[string]string{
		"Notice":             *req.Notice,
		"PopupNoticeEnabled": strconv.FormatBool(*req.PopupNoticeEnabled),
		"PopupNoticeSync":    strconv.FormatBool(*req.PopupNoticeSync),
		"PopupNoticeContent": *req.PopupNoticeContent,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "option.update", map[string]interface{}{"key": "NoticeSettings"})
	common.ApiSuccess(c, nil)
}

func GetPopupNotice(c *gin.Context) {
	common.ApiSuccess(c, model.CurrentPopupNotice())
}
