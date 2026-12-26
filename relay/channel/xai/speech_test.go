package xai

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestGrokSpeechRoundTrip(t *testing.T) {
	const spokenText = "Привет!"
	const audioBytes = "test audio bytes"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/tts" || r.Header.Get("Authorization") != "Bearer demo" {
			t.Errorf("unexpected speech request path or authentication")
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		var payload map[string]any
		if err := json.Unmarshal(body, &payload); err != nil || payload["text"] != spokenText ||
			payload["voice_id"] != "eve" || payload["language"] != "auto" || len(payload) != 3 {
			t.Errorf("unexpected speech request: %s", body)
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = io.WriteString(w, audioBytes)
	}))
	defer upstream.Close()

	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/audio/speech", nil)
	ctx.Request.Header.Set("Content-Type", "application/json")
	info := &relaycommon.RelayInfo{
		RelayMode: relayconstant.RelayModeAudioSpeech,
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelBaseUrl: upstream.URL,
			ChannelType:    constant.ChannelTypeXai,
			ApiKey:         "demo",
		},
	}
	info.SetEstimatePromptTokens(len([]rune(spokenText)))
	adaptor := &Adaptor{}
	requestBody, err := adaptor.ConvertAudioRequest(ctx, info, dto.AudioRequest{Model: "grok-voice", Input: spokenText})
	require.NoError(t, err)
	response, err := adaptor.DoRequest(ctx, info, requestBody)
	require.NoError(t, err)
	usage, upstreamErr := adaptor.DoResponse(ctx, response.(*http.Response), info)
	require.Nil(t, upstreamErr)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, audioBytes, recorder.Body.String())
	require.Equal(t, len([]rune(spokenText)), usage.(*dto.Usage).TotalTokens)
}

func TestGrokSpeechRejectsJSONResponse(t *testing.T) {
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/audio/speech", nil)
	_, err := (&Adaptor{}).DoResponse(ctx, &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": {"application/json"}},
		Body:       io.NopCloser(strings.NewReader("{}")),
	}, &relaycommon.RelayInfo{RelayMode: relayconstant.RelayModeAudioSpeech})
	require.NotNil(t, err)
	require.Equal(t, http.StatusBadGateway, err.StatusCode)
}
