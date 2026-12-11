package claude

import (
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestClaudeStreamFailureBoundary(t *testing.T) {
	timeout := constant.StreamingTimeout
	t.Cleanup(func() { constant.StreamingTimeout = timeout })
	constant.StreamingTimeout = 30
	const start = `{"type":"message_start","message":{"id":"msg_1","model":"claude-test","usage":{"input_tokens":12,"output_tokens":1}}}`
	const failure = `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`
	const text = `{"type":"content_block_delta","delta":{"type":"text_delta","text":"some delivered words"}}`
	const tool = `{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"call_1","name":"lookup"}}`
	for _, format := range []types.RelayFormat{types.RelayFormatOpenAI, types.RelayFormatClaude} {
		for _, tc := range []struct {
			name          string
			events        []string
			retry, settle bool
		}{
			{"before first event", []string{failure}, true, false}, {"start only", []string{start, failure}, false, false},
			{"after text", []string{start, text, failure}, false, true}, {"after tool", []string{start, tool, failure}, false, true},
		} {
			t.Run(string(format)+"/"+tc.name, func(t *testing.T) {
				recorder := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(recorder)
				c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
				info := &relaycommon.RelayInfo{IsStream: true, DisablePing: true, RelayFormat: format, ChannelMeta: &relaycommon.ChannelMeta{UpstreamModelName: "claude-test"}}
				body := "data: " + strings.Join(tc.events, "\n\ndata: ") + "\n\n"
				usage, err := ClaudeStreamHandler(c, &http.Response{Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}, info)
				if !tc.settle {
					require.NotNil(t, err)
					assert.Equal(t, tc.retry, !types.IsSkipRetryError(err))
					assert.Nil(t, usage)
					assert.NotContains(t, recorder.Body.String(), "Overloaded")
					return
				}
				require.Nil(t, err)
				require.NotNil(t, usage)
				require.NotNil(t, usage.BillingUsage)
				require.NotNil(t, usage.BillingUsage.ClaudeUsage)
				assert.Equal(t, 12, usage.PromptTokens)
				assert.Positive(t, usage.CompletionTokens)
				assert.Equal(t, usage.CompletionTokens, usage.BillingUsage.ClaudeUsage.OutputTokens)
				assert.Equal(t, 1, strings.Count(recorder.Body.String(), "Overloaded"))
				if format == types.RelayFormatClaude {
					assert.Contains(t, recorder.Body.String(), "event: error\n")
				} else {
					assert.Contains(t, recorder.Body.String(), "data: [DONE]")
				}
			})
		}
	}
}
