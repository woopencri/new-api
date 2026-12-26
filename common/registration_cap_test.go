package common

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDashboardCapOverrideTakesPrecedenceOverEnvironment(t *testing.T) {
	oldDefaults, oldOptions := capDefaults, OptionMap
	t.Cleanup(func() { capDefaults, OptionMap = oldDefaults, oldOptions })
	capDefaults = CapSettings{Enabled: true, SiteURL: "https://example.com/site", SecretKey: "env-secret"}
	OptionMap = map[string]string{}
	assert.Equal(t, capDefaults, RegistrationCapSettings())
	override := CapSettings{Enabled: false, SiteURL: "http://cap-captcha:3000/site", SecretKey: "dashboard-secret"}
	data, err := Marshal(override)
	require.NoError(t, err)
	OptionMap[RegistrationCapOption] = string(data)
	assert.Equal(t, override, RegistrationCapSettings())
}
