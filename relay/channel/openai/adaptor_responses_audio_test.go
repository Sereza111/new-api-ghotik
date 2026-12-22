package openai

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestNormalizeOpenAIResponsesAudioInput(t *testing.T) {
	input := json.RawMessage(`[{"role":"user","content":[{"type":"input_text","text":"Transcribe this."},{"type":"input_audio","input_audio":{"data":"QUJD","format":"wav"}}]}]`)

	got, err := normalizeOpenAIResponsesAudioInput(input)
	require.NoError(t, err)
	assert.Equal(t, "data:audio/wav;base64,QUJD", gjson.GetBytes(got, "0.content.1.audio_url").String())
	assert.False(t, gjson.GetBytes(got, "0.content.1.input_audio").Exists())
	assert.Equal(t, "Transcribe this.", gjson.GetBytes(got, "0.content.0.text").String())
}

func TestNormalizeOpenAIResponsesAudioInputPreservesResponsesAudioURL(t *testing.T) {
	input := json.RawMessage(`[{"role":"user","content":[{"type":"input_text","text":"Keep this."},{"type":"input_audio","audio_url":"data:audio/wav;base64,QUJD"},{"type":"input_image","image_url":"https://example.test/image.png"}]}]`)

	got, err := normalizeOpenAIResponsesAudioInput(input)
	require.NoError(t, err)
	assert.Equal(t, string(input), string(got))
}
