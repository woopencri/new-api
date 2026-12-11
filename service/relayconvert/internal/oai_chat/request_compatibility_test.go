package oaichat

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestChatToGeminiImageConfig(t *testing.T) {
	for _, tc := range []struct{ name, params, want string }{
		{"top-level", `,"imageConfig":{"aspectRatio":"16:9","imageSize":"2K","extra":false}`, `{"aspectRatio":"16:9","imageSize":"2K","extra":false}`},
		{"extra body takes precedence", `,"imageConfig":{"aspectRatio":"1:1"},"extra_body":{"google":{"image_config":{"aspect_ratio":"4:3"}}}`, `{"aspectRatio":"4:3"}`},
		{"absent", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var req dto.GeneralOpenAIRequest
			require.NoError(t, common.UnmarshalJsonStr(`{"model":"gemini-test","messages":[{"role":"user","content":"draw"}]`+tc.params+`}`, &req))
			got, err := OpenAIChatRequestToGeminiGenerateContent(nil, req, nil)
			require.NoError(t, err)
			if tc.want == "" {
				assert.Empty(t, got.GenerationConfig.ImageConfig)
			} else {
				assert.JSONEq(t, tc.want, string(got.GenerationConfig.ImageConfig))
			}
		})
	}
}

func TestClaudeToolResultsMatchAdjacentAssistantCalls(t *testing.T) {
	var req dto.GeneralOpenAIRequest
	require.NoError(t, common.UnmarshalJsonStr(`{"model":"claude-test","messages":[{"role":"user","content":"check both"},{"role":"assistant","content":null,"tool_calls":[{"id":"a","type":"function","function":{"name":"check","arguments":"{\"id\":9007199254740993}"}}]},{"role":"assistant","content":"...","tool_calls":[{"id":"b","type":"function","function":{"name":"check","arguments":"{}"}}]},{"role":"tool","tool_call_id":"a","content":"first"},{"role":"tool","tool_call_id":"b","content":"second"},{"role":"assistant","content":"finished"}]}`, &req))
	got, err := OpenAIChatRequestToClaudeMessages(nil, req)
	require.NoError(t, err)
	require.Len(t, got.Messages, 4)
	blocks := got.Messages[1].Content.([]dto.ClaudeMediaMessage)
	require.Len(t, blocks, 3)
	assert.Equal(t, "a", blocks[0].Id)
	args, err := common.Marshal(blocks[0].Input)
	require.NoError(t, err)
	assert.Equal(t, `{"id":9007199254740993}`, string(args))
	assert.Equal(t, "...", blocks[1].GetText())
	assert.Equal(t, "b", blocks[2].Id)
	results := got.Messages[2].Content.([]dto.ClaudeMediaMessage)
	require.Len(t, results, 2)
	assert.Equal(t, "a", results[0].ToolUseId)
	assert.Equal(t, "b", results[1].ToolUseId)
	assert.Equal(t, "finished", got.Messages[3].Content)
}
