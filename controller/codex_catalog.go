package controller

import (
	_ "embed"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/hashicorp/go-version"
)

// Upstream OpenAI Codex rust-v0.180.0-alpha.5, pinned in THIRD-PARTY-LICENSES.md.
// Keep native tool, context and reasoning metadata intact. Never fetch model
// instructions from a request-supplied URL or forward a VL key upstream.
//
//go:embed codex_catalog/models.json
var codexCatalogJSON []byte

type codexModelTemplate struct {
	slug     string
	label    string
	priority int
	minimum  *version.Version
	record   map[string]any
}

var codexTemplates = sync.OnceValues(func() ([]codexModelTemplate, error) {
	var catalog struct {
		Models []map[string]any `json:"models"`
	}
	if err := common.Unmarshal(codexCatalogJSON, &catalog); err != nil {
		return nil, err
	}
	var result []codexModelTemplate
	for _, record := range catalog.Models {
		slug, _ := record["slug"].(string)
		if record["visibility"] != "list" || record["supported_in_api"] != true || !relaycommon.SupportsFast(slug) {
			continue
		}
		minimum, _ := record["minimal_client_version"].(string)
		v, err := version.NewVersion(minimum)
		if err != nil {
			return nil, err
		}
		displayName, ok := record["display_name"].(string)
		priority, hasPriority := record["priority"].(float64)
		if !ok || !hasPriority {
			return nil, fmt.Errorf("invalid Codex label or priority for %s", slug)
		}
		// In particular, the bundled 6 Sol and Luna presets default to priority.
		// No VL model may select a paid speed or promote another route implicitly.
		record["default_service_tier"] = nil
		record["upgrade"] = nil
		record["availability_nux"] = nil
		result = append(result, codexModelTemplate{
			slug: slug, minimum: v, record: record, priority: int(priority),
			label: strings.ReplaceAll(strings.TrimPrefix(displayName, "GPT-"), "-", " "),
		})
	}
	return result, nil
})

func ListCodexModels(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	c.Writer.Header().Add("Vary", "Authorization")
	var client *version.Version
	if raw := c.Query("client_version"); raw != "" {
		var err error
		client, err = version.NewVersion(raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "invalid client_version"}})
			return
		}
	}
	names, _, err := accessibleModelNames(c)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "get user group failed"}})
		return
	}
	templates, err := codexTemplates()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "model catalog unavailable"}})
		return
	}
	now := time.Now()
	models := make([]map[string]any, 0, len(templates))
	var shortcuts []map[string]any
	for _, m := range templates {
		if !slices.Contains(names, m.slug) || (client != nil && client.LessThan(m.minimum)) {
			continue
		}
		record := maps.Clone(m.record)
		var speeds []string
		var tiers []gin.H
		for i, speed := range relaycommon.CodexSpeeds(m.slug, now) {
			speeds = append(speeds, strings.ToLower(speed.Name))
			tiers = append(tiers, gin.H{"id": speed.Tier, "name": speed.Name, "description": fmt.Sprintf("VL API · ×%d", speed.Multiplier)})

			// Desktop hides the native speed selector for API-key sessions.
			// Preserve the base model's tools/efforts, but never offer another
			// speed on top of a shortcut or promote one to the default.
			shortcut := maps.Clone(m.record)
			shortcut["slug"] = speed.Slug(m.slug)
			shortcut["display_name"] = fmt.Sprintf("%s · ⚡ %s ×%d", m.label, speed.Name, speed.Multiplier)
			shortcut["description"] = fmt.Sprintf("VL API · %s · %s · ×%d", m.slug, speed.Name, speed.Multiplier)
			shortcut["priority"] = 100 + 2*m.priority + i
			shortcut["additional_speed_tiers"] = []string{}
			shortcut["service_tiers"] = []gin.H{}
			shortcuts = append(shortcuts, shortcut)
		}
		record["additional_speed_tiers"] = speeds
		record["service_tiers"] = tiers
		models = append(models, record)
	}
	c.JSON(http.StatusOK, gin.H{"models": append(models, shortcuts...)})
}
