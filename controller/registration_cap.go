package controller

import (
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

func RegistrationCap(c *gin.Context) {
	cfg := common.RegistrationCapSettings()
	if !cfg.Enabled || cfg.SiteURL == "" || !common.RegisterEnabled || !common.PasswordRegisterEnabled {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	var body io.Reader
	redeem := c.Param("step") == "redeem"
	if redeem {
		body = c.Request.Body
	} else if c.Param("step") != "challenge" {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	res, err := service.CapChallengeRequest(c.Request.Context(), cfg.SiteURL, redeem, c.ClientIP(), c.Request.UserAgent(), c.GetHeader("Origin"), body)
	if err != nil {
		c.AbortWithStatus(http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	const maxResponse = 1 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, maxResponse+1))
	if err != nil || len(data) > maxResponse || (res.StatusCode >= 300 && res.StatusCode < 400) {
		c.AbortWithStatus(http.StatusBadGateway)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(res.StatusCode, "application/json", data)
}

func verifyRegistrationCap(c *gin.Context, identity string) bool {
	valid, err := service.VerifyRegistrationCap(c.Request.Context(), middleware.RegistrationCapConfig(c), c.GetHeader("X-Cap-Token"), c.ClientIP(), identity)
	if err != nil {
		logger.LogWarn(c.Request.Context(), "Cap registration verification unavailable")
	}
	if !valid {
		common.ApiErrorI18n(c, i18n.MsgRegistrationCheckFailed)
	}
	return valid
}
