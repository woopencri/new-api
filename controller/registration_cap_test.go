package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupCapRegistration(t *testing.T, upstream http.HandlerFunc) *gin.Engine {
	t.Helper()
	prevURL, prevSecret := common.CapSiteURL, common.CapSecretKey
	reg, pw, email := common.RegisterEnabled, common.PasswordRegisterEnabled, common.EmailVerificationEnabled
	quota, def := common.QuotaForNewUser, constant.GenerateDefaultToken
	upstreamServer := httptest.NewServer(upstream)
	t.Cleanup(func() {
		upstreamServer.Close()
		common.CapSiteURL, common.CapSecretKey = prevURL, prevSecret
		common.RegisterEnabled, common.PasswordRegisterEnabled, common.EmailVerificationEnabled = reg, pw, email
		common.QuotaForNewUser, constant.GenerateDefaultToken = quota, def
	})
	common.CapSiteURL, common.CapSecretKey = upstreamServer.URL+"/test-site", "test-secret"
	common.RegisterEnabled, common.PasswordRegisterEnabled, common.EmailVerificationEnabled = true, true, true
	common.QuotaForNewUser, constant.GenerateDefaultToken = 150, false
	r := gin.New()
	require.NoError(t, r.SetTrustedProxies(nil))
	r.POST("/cap/:step", RegistrationCap)
	r.POST("/register", Register)
	r.GET("/verification", SendEmailVerification)
	return r
}

func TestRegistrationCapOnlyProxiesPublicSteps(t *testing.T) {
	r := setupCapRegistration(t, func(w http.ResponseWriter, req *http.Request) {
		assert.Equal(t, http.MethodPost, req.Method)
		assert.Empty(t, req.Header.Get("Cookie"))
		assert.Empty(t, req.Header.Get("Authorization"))
		assert.Equal(t, "192.0.2.1", req.Header.Get("X-Real-IP"))
		assert.Equal(t, "https://app.example.com", req.Header.Get("Origin"))
		switch req.URL.Path {
		case "/test-site/challenge":
			assert.Equal(t, "action=register", req.URL.RawQuery)
		case "/test-site/redeem":
			var body map[string]string
			assert.NoError(t, common.DecodeJson(req.Body, &body))
			assert.Equal(t, "proof", body["token"])
		default:
			t.Errorf("unexpected upstream path %s", req.URL.Path)
		}
		w.Header().Set("Set-Cookie", "test=private")
		_, _ = w.Write([]byte(`{"success":true}`))
	})
	for _, step := range []string{"challenge", "redeem", "siteverify", "admin"} {
		req := httptest.NewRequest(http.MethodPost, "/cap/"+step+"?action=other", strings.NewReader(`{"token":"proof"}`))
		req.Header.Set("Cookie", "sid=test")
		req.Header.Set("Authorization", "Bearer private")
		req.Header.Set("Origin", "https://app.example.com")
		req.Header.Set("X-Real-IP", "203.0.113.4")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if step == "siteverify" || step == "admin" {
			assert.Equal(t, http.StatusNotFound, w.Code)
			continue
		}
		assert.Equal(t, http.StatusOK, w.Code)
		assert.Equal(t, `{"success":true}`, w.Body.String())
		assert.Empty(t, w.Header().Get("Set-Cookie"))
		assert.Equal(t, "no-store", w.Header().Get("Cache-Control"))
	}
}

func TestRegistrationCapRejectsEmailRequestsBeforeIssuingCodes(t *testing.T) {
	const email = "no-cap@example.com"
	r := setupCapRegistration(t, func(w http.ResponseWriter, req *http.Request) {
		assert.Equal(t, "/test-site/siteverify", req.URL.Path)
		var input struct {
			Response string
			Account  struct{ ID string }
		}
		if !assert.NoError(t, common.DecodeJson(req.Body, &input)) {
			return
		}
		assert.Equal(t, "invalid", input.Response)
		assert.Equal(t, common.HmacSha256("email:"+email, "test-secret"), input.Account.ID)
		_, _ = w.Write([]byte(`{"success":false}`))
	})
	domain, alias := common.EmailDomainRestrictionEnabled, common.EmailAliasRestrictionEnabled
	common.EmailDomainRestrictionEnabled, common.EmailAliasRestrictionEnabled = false, false
	t.Cleanup(func() {
		common.EmailDomainRestrictionEnabled, common.EmailAliasRestrictionEnabled = domain, alias
		common.DeleteKey(email, common.CapRegistrationPurpose)
	})
	common.RegisterVerificationCodeWithKey(email, "765432", common.CapRegistrationPurpose)
	for _, token := range []string{"", "invalid"} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/verification?email="+email, nil)
		req.Header.Set("X-Cap-Token", token)
		r.ServeHTTP(w, req)
		var result struct {
			Success bool
			Message string
		}
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
		assert.False(t, result.Success)
		assert.NotEmpty(t, result.Message)
		assert.True(t, common.VerifyCodeWithKey(email, "765432", common.CapRegistrationPurpose))
	}
}

func TestRegistrationCapRequiresRegistrationCodeAndPreservesGift(t *testing.T) {
	db := setupManageUserTestDB(t)
	r := setupCapRegistration(t, func(w http.ResponseWriter, req *http.Request) {
		t.Error("email registration must not redeem Cap twice")
		w.WriteHeader(http.StatusForbidden)
	})
	const email = "cap-user@example.com"
	const body = `{"username":"capuser","password":"password123","email":"cap-user@example.com","verification_code":"123456"}`
	common.RegisterVerificationCodeWithKey(email, "123456", common.EmailVerificationPurpose)
	t.Cleanup(func() {
		common.DeleteKey(email, common.EmailVerificationPurpose)
		common.DeleteKey(email, common.CapRegistrationPurpose)
	})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/register", strings.NewReader(body)))
	var result struct {
		Success bool `json:"success"`
	}
	require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
	require.False(t, result.Success, "binding codes cannot authorize registration")
	common.RegisterVerificationCodeWithKey(email, "123456", common.CapRegistrationPurpose)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/register", strings.NewReader(body)))
	require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
	require.True(t, result.Success, w.Body.String())
	var user model.User
	require.NoError(t, db.Where("email = ?", email).First(&user).Error)
	assert.Equal(t, 150, user.Quota)
	assert.False(t, common.VerifyCodeWithKey(email, "123456", common.CapRegistrationPurpose))
}

func TestRegistrationCapChecksDirectSignupAndRejectsFailures(t *testing.T) {
	db := setupManageUserTestDB(t)
	r := setupCapRegistration(t, func(w http.ResponseWriter, req *http.Request) {
		assert.Equal(t, "/test-site/siteverify", req.URL.Path)
		var data struct {
			Secret, Response, RemoteIP, Action string
			Account                            struct{ ID, Event string }
		}
		if !assert.NoError(t, common.DecodeJson(req.Body, &data)) {
			return
		}
		assert.Equal(t, "test-secret", data.Secret)
		assert.Equal(t, "register", data.Action)
		assert.Equal(t, "192.0.2.1", data.RemoteIP)
		assert.Equal(t, "signup", data.Account.Event)
		assert.NotContains(t, data.Account.ID, "capuser")
		switch data.Response {
		case "good":
			_, _ = w.Write([]byte(`{"success":true,"action":"register","account":{"verdict":"allow"}}`))
		case "wrong":
			_, _ = w.Write([]byte(`{"success":true,"action":"login"}`))
		case "denied":
			_, _ = w.Write([]byte(`{"success":true,"action":"register","account":{"verdict":"deny"}}`))
		case "error":
			w.WriteHeader(http.StatusServiceUnavailable)
		default:
			_, _ = w.Write([]byte(`{"success":false}`))
		}
	})
	common.EmailVerificationEnabled = false
	for _, token := range []string{"", "bad", "error", "wrong", "denied", "good"} {
		req := httptest.NewRequest(http.MethodPost, "/register", strings.NewReader(`{"username":"capuser","password":"password123"}`))
		req.Header.Set("X-Cap-Token", token)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		var result struct {
			Success bool `json:"success"`
		}
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
		require.Equal(t, token == "good", result.Success, token+" "+w.Body.String())
	}
	var count int64
	require.NoError(t, db.Model(&model.User{}).Count(&count).Error)
	assert.Equal(t, int64(1), count)
}
