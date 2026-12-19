package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestCCSwitchSettingsRoundTrip(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	previousDB, previousMap := model.DB, common.OptionMap
	previousLogDB, previousRedis := model.LOG_DB, common.RedisEnabled
	model.LOG_DB, common.RedisEnabled = db, false
	model.DB, common.OptionMap = db, map[string]string{}
	t.Cleanup(func() {
		model.LOG_DB, common.RedisEnabled = previousLogDB, previousRedis
		model.DB, common.OptionMap = previousDB, previousMap
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, db.AutoMigrate(&model.Option{}, &model.User{}, &model.Log{}))
	require.NoError(t, db.Create(&model.User{Id: 1, Username: "admin"}).Error)

	const settings = `{"name_prefix":" LinAPI ","base_url":"https://api.example.com/gw","icon_url":"https://cdn.example.com/site.png","secret":"never publish"}`
	body, err := common.Marshal(OptionUpdateRequest{Key: "CCSwitchSettings", Value: settings})
	require.NoError(t, err)
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Set("id", 1)
	ctx.Request = httptest.NewRequest(http.MethodPut, "/api/option/", bytes.NewReader(body))
	UpdateOption(ctx)
	require.Equal(t, http.StatusOK, response.Code)
	var saved model.Option
	require.NoError(t, db.First(&saved, &model.Option{Key: "CCSwitchSettings"}).Error)
	assert.JSONEq(t, `{"name_prefix":"LinAPI","base_url":"https://api.example.com/gw","icon_url":"https://cdn.example.com/site.png"}`, saved.Value)

	response = httptest.NewRecorder()
	ctx, _ = gin.CreateTestContext(response)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
	GetStatus(ctx)
	var payload struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
	assert.Equal(t, map[string]any{
		"name_prefix": "LinAPI",
		"base_url":    "https://api.example.com/gw",
		"icon_url":    "https://cdn.example.com/site.png",
	}, payload.Data["cc_switch"])
}

func TestCCSwitchRejectsInvalidImportURLs(t *testing.T) {
	for _, value := range []string{
		`{"base_url":"javascript:alert(1)"}`,
		`{"base_url":"https://user:pass@api.example.com"}`,
		`{"base_url":"https://api.example.com?token=test"}`,
		`{"base_url":"https://api.example.com,https://example.org"}`,
		`{"icon_url":"http://example.com/icon.png"}`,
		`{"icon_url":"https://127.0.0.1/icon.png"}`,
		`{"icon_url":"https://cdn.example.com:8443/icon.png"}`,
	} {
		t.Run(value, func(t *testing.T) {
			body, err := common.Marshal(OptionUpdateRequest{Key: "CCSwitchSettings", Value: value})
			require.NoError(t, err)
			response := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(response)
			ctx.Request = httptest.NewRequest(http.MethodPut, "/api/option/", bytes.NewReader(body))
			UpdateOption(ctx)
			var result struct {
				Success bool   `json:"success"`
				Message string `json:"message"`
			}
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &result))
			assert.False(t, result.Success)
			assert.NotEmpty(t, result.Message)
		})
	}
}
