package openai

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestChatParametersFollowMappedModelAndEffort(t *testing.T) {
	for _, tc := range []struct {
		model, effort, base string
		modern, sampling    bool
	}{
		{"gpt-5.4", "", "gpt-5.4", true, true}, {"gpt-5.4-pro", "none", "gpt-5.4-pro", true, false},
		{"gpt-6-sol-high", "none", "gpt-6-sol", true, false}, {"gpt-6-luna-2026-09-01", "", "gpt-6-luna-2026-09-01", true, true},
		{"gpt-6.1-terra", "", "gpt-6.1-terra", true, false}, {"gpt-6.1-terra-none", "high", "gpt-6.1-terra", true, true},
		{"gpt-6.2-astra", "none", "gpt-6.2-astra", true, false}, {"gpt-6.2-sol", "", "gpt-6.2-sol", true, false},
		{"gpt-6.2-sol-custom-high", "", "gpt-6.2-sol-custom-high", false, true},
	} {
		t.Run(tc.model, func(t *testing.T) {
			var req dto.GeneralOpenAIRequest
			require.NoError(t, common.UnmarshalJsonStr(`{"messages":[{"role":"system","content":"hello"}],"max_tokens":13,"temperature":0,"top_p":0,"logprobs":false,"top_logprobs":0}`, &req))
			req.Model, req.ReasoningEffort = tc.model, tc.effort
			info := &relaycommon.RelayInfo{OriginModelName: "alias", ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeOpenAI, UpstreamModelName: tc.model}}
			_, err := (&Adaptor{}).ConvertOpenAIRequest(nil, info, &req)
			require.NoError(t, err)
			fields := req.ToMap()
			assert.Equal(t, tc.base, req.Model)
			if tc.modern {
				assert.Equal(t, float64(13), fields["max_completion_tokens"])
				assert.NotContains(t, fields, "max_tokens")
				assert.Equal(t, "developer", req.Messages[0].Role)
			} else {
				assert.Contains(t, fields, "max_tokens")
				assert.Equal(t, "system", req.Messages[0].Role)
			}
			for k, v := range map[string]any{"temperature": float64(0), "top_p": float64(0), "logprobs": false, "top_logprobs": float64(0)} {
				if tc.sampling {
					assert.Equal(t, v, fields[k], k)
				} else {
					assert.NotContains(t, fields, k)
				}
			}
		})
	}
}

func TestExplicitCompletionLimitOverridesLegacyLimit(t *testing.T) {
	var req dto.GeneralOpenAIRequest
	require.NoError(t, common.UnmarshalJsonStr(`{"model":"gpt-5.4","max_tokens":13,"max_completion_tokens":0}`, &req))
	info := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeOpenAI, UpstreamModelName: req.Model}}
	_, err := (&Adaptor{}).ConvertOpenAIRequest(nil, info, &req)
	require.NoError(t, err)
	fields := req.ToMap()
	assert.Equal(t, float64(0), fields["max_completion_tokens"])
	assert.NotContains(t, fields, "max_tokens")
}
