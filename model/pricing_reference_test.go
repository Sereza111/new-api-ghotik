/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.
*/
package model

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetPricingReferencePriceReturnsCatalogPrices(t *testing.T) {
	referencePrice := getPricingReferencePrice("gpt-5.6-sol")

	require.NotNil(t, referencePrice)
	assert.Equal(t, 4.0, referencePrice.InputUSD)
	assert.Equal(t, 20.0, referencePrice.OutputUSD)
	assert.Zero(t, referencePrice.RequestUSD)
}

func TestGetPricingReferencePriceReturnsAstraStandardPrices(t *testing.T) {
	for _, tc := range []struct {
		model         string
		input, output float64
	}{
		{model: "gpt-6-astra", input: 10, output: 50},
		{model: "gpt-6.2-astra", input: 8, output: 40},
		{model: "gpt-6.2-sol", input: 2, output: 10},
	} {
		t.Run(tc.model, func(t *testing.T) {
			referencePrice := getPricingReferencePrice(tc.model)
			require.NotNil(t, referencePrice)
			assert.Equal(t, tc.input, referencePrice.InputUSD)
			assert.Equal(t, tc.output, referencePrice.OutputUSD)
			assert.Zero(t, referencePrice.RequestUSD)
		})
	}
}

func TestGetPricingReferencePriceReturnsImageModelPrices(t *testing.T) {
	for _, modelName := range []string{"gpt-image-2.5-flare", "gpt-image-2.5-sunburst"} {
		referencePrice := getPricingReferencePrice(modelName)
		require.NotNil(t, referencePrice)
		if modelName == "gpt-image-2.5-flare" {
			assert.Equal(t, 0.5, referencePrice.RequestUSD)
		} else {
			assert.Equal(t, 1.0, referencePrice.RequestUSD)
		}
		assert.Zero(t, referencePrice.InputUSD)
		assert.Zero(t, referencePrice.OutputUSD)
	}
}

func TestGetPricingReferencePriceReturnsIndependentCopy(t *testing.T) {
	first := getPricingReferencePrice("gpt-5.6-sol")
	require.NotNil(t, first)
	first.InputUSD = 999

	second := getPricingReferencePrice("gpt-5.6-sol")
	require.NotNil(t, second)
	assert.Equal(t, 4.0, second.InputUSD)
}

func TestGetPricingReferencePriceOmitsUnknownModels(t *testing.T) {
	assert.Nil(t, getPricingReferencePrice("custom-model"))
}

func TestPricingReferencePriceCanBeConfigured(t *testing.T) {
	previous := PricingReferencePrice2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdatePricingReferencePriceByJSONString(previous))
	})

	require.NoError(t, UpdatePricingReferencePriceByJSONString(`{
		"gemini-3-flash":{"input_usd":0.5,"output_usd":3}
	}`))

	referencePrice := getPricingReferencePrice("gemini-3-flash")
	require.NotNil(t, referencePrice)
	assert.Equal(t, 0.5, referencePrice.InputUSD)
	assert.Equal(t, 3.0, referencePrice.OutputUSD)
	assert.Nil(t, getPricingReferencePrice("gpt-5.6-sol"))
}

func TestPricingReferencePriceRejectsInvalidEntries(t *testing.T) {
	for _, jsonStr := range []string{
		`null`,
		`{"":{"input_usd":1}}`,
		`{"model":{"input_usd":-1}}`,
		`{"model":{}}`,
	} {
		assert.Error(t, ValidatePricingReferencePriceJSON(jsonStr))
	}
}
