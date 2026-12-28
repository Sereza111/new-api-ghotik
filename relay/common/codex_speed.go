package common

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/tidwall/gjson"
)

// CodexSpeed is a picker shortcut to the existing service_tier policy. The
// price is part of the ID so a stale promotional choice cannot cost more.
type CodexSpeed struct {
	Tier       string
	Name       string
	Multiplier int
}

func (s CodexSpeed) Slug(model string) string {
	return fmt.Sprintf("%s-vl-%s-x%d", model, strings.ToLower(s.Name), s.Multiplier)
}

func CodexSpeeds(model string, at time.Time) []CodexSpeed {
	if !SupportsFast(model) {
		return nil
	}
	speeds := []CodexSpeed{{Tier: "priority", Name: "Fast", Multiplier: 2}}
	if rate := UltraFastRate(model, at); rate > 0 {
		speeds = append(speeds, CodexSpeed{Tier: "ultrafast", Name: "UltraFast", Multiplier: rate})
	}
	return speeds
}

// ResolveCodexSpeed is shared by HTTP, compaction and WebSocket requests.
// Only exact advertised aliases map to a base model. The same access checks,
// channel selection, billing and settlement then apply as to a native request.
func ResolveCodexSpeed(model string, raw []byte, at time.Time) (string, string, error) {
	base, suffix, found := strings.Cut(model, "-vl-")
	if !found || !strings.HasPrefix(base, "gpt-") || !(strings.HasPrefix(suffix, "fast-") || strings.HasPrefix(suffix, "ultrafast-")) {
		return model, "", nil
	}
	var tier string
	for _, speed := range CodexSpeeds(base, at) {
		if speed.Slug(base) == model {
			tier = speed.Tier
			break
		}
	}
	if tier == "" {
		return "", "", errors.New("this VL speed or price is unavailable; refresh the Codex model list and select a current option")
	}

	// Match the typed JSON decoder as well as passthrough bodies. Never
	// overwrite an explicit, different tier or ambiguous top-level fields.
	var seenModel, seenTier, conflict bool
	gjson.ParseBytes(raw).ForEach(func(key, value gjson.Result) bool {
		switch {
		case strings.EqualFold(key.Str, "model"):
			conflict = seenModel || key.Raw != `"model"` || value.Str != model
			seenModel = true
		case strings.EqualFold(key.Str, "service_tier"):
			conflict = seenTier || key.Raw != `"service_tier"` || (value.Type != gjson.Null &&
				value.Str != tier && !(tier == "priority" && value.Str == "fast"))
			seenTier = true
		}
		return !conflict
	})
	if conflict || !seenModel {
		return "", "", errors.New("conflicting model or service_tier for the selected VL speed")
	}
	return base, tier, nil
}
