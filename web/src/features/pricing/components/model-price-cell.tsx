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

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { getCurrencyLabel } from "@/lib/currency";
import { useSystemConfigStore } from "@/stores/system-config-store";

import { DEFAULT_TOKEN_UNIT } from "../constants";
import { useBillingTime } from "../hooks/use-billing-time";
import {
  formatDynamicUnitPrice,
  getDynamicDisplayGroupRatio,
  getDynamicPriceUnitLabelKey,
  getDynamicPricingSummary,
  isUnconfiguredTaskUsageModel,
} from "../lib/dynamic-price";
import { isTokenBasedModel } from "../lib/model-helpers";
import {
  formatPrice,
  formatRequestPrice,
  stripTrailingZeros,
} from "../lib/price";
import {
  formatReferencePrice,
  getDynamicTokenDiscountPercent,
  getRequestDiscountPercent,
  getTokenDiscountPercent,
} from "../lib/reference-price";
import { taskUsageUnitLabel } from "../lib/task-price-display";
import type { PricingModel, TokenUnit } from "../types";
import { PriceComparison } from "./price-comparison";

export type ModelPriceCellOptions = {
  tokenUnit?: TokenUnit;
  priceRate?: number;
  usdExchangeRate?: number;
  showRechargePrice?: boolean;
  selectedGroup?: string;
};

export function ModelPriceCell(props: {
  model: PricingModel;
  options?: ModelPriceCellOptions;
  showExpression?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const currency = useSystemConfigStore((state) => state.config.currency);
  const currencyLabel =
    currency.quotaDisplayType === "TOKENS" ? "USD" : getCurrencyLabel();
  const options = props.options ?? {};
  const tokenUnit = options.tokenUnit ?? DEFAULT_TOKEN_UNIT;
  const tokenUnitLabel = tokenUnit === "K" ? "1K" : "1M";
  const inputUnit = props.model.model_name === "grok-voice"
    ? t("{{unit}} characters", { unit: tokenUnitLabel })
    : t("{{unit}} tokens", { unit: tokenUnitLabel });
  const billingTime = useBillingTime(props.model.billing_expr);
  const dynamicGroupRatio = getDynamicDisplayGroupRatio(
    props.model,
    options.selectedGroup,
  );
  const dynamic = useMemo(
    () =>
      getDynamicPricingSummary(props.model, {
        priceRate: options.priceRate,
        usdExchangeRate: options.usdExchangeRate,
        showRechargePrice: options.showRechargePrice,
        now: billingTime === undefined ? undefined : new Date(billingTime),
        tokenUnit,
        showCurrencySymbol: false,
        groupRatioMultiplier: dynamicGroupRatio,
      }),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      props.model,
      tokenUnit,
      options.priceRate,
      options.usdExchangeRate,
      options.showRechargePrice,
      options.selectedGroup,
      dynamicGroupRatio,
      billingTime,
      currency,
    ],
  );
  let metrics: Array<{ label: string; value: string }>;
  const providerCaption = dynamic?.providerCount
    ? t("{{count}} providers", { count: dynamic.providerCount })
    : "";
  const unconfiguredCaption = dynamic?.hasUnconfiguredProviders
    ? t("Not configured for some providers")
    : "";
  let caption = `${currencyLabel} / ${inputUnit}`;

  if (dynamic) {
    if (dynamic.isSpecialExpression) {
      return (
        <span className="block max-w-full min-w-0">
          <span className="text-muted-foreground block truncate text-sm">
            {t("Special billing expression")}
          </span>
          {providerCaption && (
            <span className="text-muted-foreground block text-xs">
              {[providerCaption, unconfiguredCaption]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
          {props.showExpression !== false && (
            <code className="text-muted-foreground mt-1 line-clamp-2 block text-xs break-all whitespace-normal">
              {dynamic.rawExpression}
            </code>
          )}
        </span>
      );
    }
    const hasRequestPrice = dynamic.primaryEntries.some(
      (entry) => entry.unit === "request" || entry.unit === "image",
    );
    const inputEntry = dynamic.primaryEntries.find(
      (entry) => entry.field === "inputPrice",
    );
    const outputEntry = dynamic.primaryEntries.find(
      (entry) => entry.field === "outputPrice",
    );
    const referenceInputPrice = formatReferencePrice(
      props.model,
      "input",
      tokenUnit,
    );
    const referenceOutputPrice = formatReferencePrice(
      props.model,
      "output",
      tokenUnit,
    );
    if (
      !dynamic.isTaskUsage &&
      !hasRequestPrice &&
      inputEntry &&
      outputEntry &&
      referenceInputPrice &&
      referenceOutputPrice
    ) {
      const currentPrices = [inputEntry, outputEntry].map((entry) =>
        stripTrailingZeros(
          formatDynamicUnitPrice(entry.value, {
            ...options,
            tokenUnit,
            groupRatioMultiplier: dynamicGroupRatio,
          }),
        ),
      );
      const comparisonCaption = [
        `/ ${inputUnit}`,
        dynamic.isTimePricing ? t("Current period price") : null,
        providerCaption || null,
        unconfiguredCaption || null,
        dynamic.tierCount > 1
          ? t("{{count}} tiers", { count: dynamic.tierCount })
          : null,
      ]
        .filter(Boolean)
        .join(" · ");

      return (
        <PriceComparison
          currentPrices={currentPrices}
          referencePrices={[referenceInputPrice, referenceOutputPrice]}
          discountPercent={getDynamicTokenDiscountPercent(
            props.model,
            inputEntry.value,
            {
              showRechargePrice: options.showRechargePrice,
              priceRate: options.priceRate,
              usdExchangeRate: options.usdExchangeRate,
              groupRatioMultiplier: dynamicGroupRatio,
            },
          )}
          unit={comparisonCaption}
        />
      );
    }
    metrics = dynamic.primaryEntries
      .slice(0, hasRequestPrice ? 3 : 2)
      .map((entry) => {
        const unit = getDynamicPriceUnitLabelKey(entry);
        const unitLabel = taskUsageUnitLabel(
          entry,
          i18n.language,
          unit ? t(unit) : "",
        );
        let suffix = unitLabel ? `/${unitLabel}` : "";
        if (hasRequestPrice && entry.unit === "token") {
          suffix = `/${inputUnit}`;
        }
        return {
          label:
            entry.labelKind === "schema"
              ? entry.shortLabel
              : t(entry.shortLabel),
          value: `${entry.formattedRange ?? entry.formatted}${suffix}`,
        };
      });
    if (metrics.length === 0) {
      return (
        <span className="text-muted-foreground text-sm">
          {dynamic.hasUnconfiguredProviders
            ? t("Not configured")
            : t("Dynamic Pricing")}
          {providerCaption && (
            <span className="block text-xs">
              {[providerCaption, unconfiguredCaption]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </span>
      );
    }
    if (dynamic.isTaskUsage || hasRequestPrice) caption = currencyLabel;
    if (dynamic.isTimePricing) caption += ` · ${t("Current period price")}`;
    if (dynamic.isMixedBilling) {
      caption += ` · ${t("Token or per-call pricing")}`;
    }
    if (providerCaption) caption += ` · ${providerCaption}`;
    if (unconfiguredCaption) caption += ` · ${unconfiguredCaption}`;
    if (dynamic.tierCount > 1) {
      caption += ` · ${t("{{count}} tiers", { count: dynamic.tierCount })}`;
    }
  } else {
    if (isUnconfiguredTaskUsageModel(props.model)) {
      return (
        <span className="text-muted-foreground text-sm">
          {t("Not configured")}
        </span>
      );
    }
    const tokenBased = isTokenBasedModel(props.model);
    if (
      !Number.isFinite(
        tokenBased ? props.model.model_ratio : props.model.model_price,
      )
    ) {
      return (
        <span className="text-muted-foreground text-sm">
          {t("Unset price")}
        </span>
      );
    }
    if (tokenBased) {
      const inputPrice = stripTrailingZeros(
        formatPrice(
          props.model,
          "input",
          tokenUnit,
          options.showRechargePrice,
          options.priceRate,
          options.usdExchangeRate,
          options.selectedGroup,
        ),
      );
      const outputPrice = stripTrailingZeros(
        formatPrice(
          props.model,
          "output",
          tokenUnit,
          options.showRechargePrice,
          options.priceRate,
          options.usdExchangeRate,
          options.selectedGroup,
        ),
      );
      const referenceInputPrice = formatReferencePrice(
        props.model,
        "input",
        tokenUnit,
      );
      const referenceOutputPrice = formatReferencePrice(
        props.model,
        "output",
        tokenUnit,
      );
      const referencePrices =
        referenceInputPrice && referenceOutputPrice
          ? [referenceInputPrice, referenceOutputPrice]
          : undefined;

      return (
        <PriceComparison
          currentPrices={[inputPrice, outputPrice]}
          referencePrices={referencePrices}
          discountPercent={getTokenDiscountPercent(props.model, "input", {
            showRechargePrice: options.showRechargePrice,
            priceRate: options.priceRate,
            usdExchangeRate: options.usdExchangeRate,
            selectedGroup: options.selectedGroup,
          })}
          unit={`/ ${inputUnit}`}
        />
      );
    }

    const currentPrice = stripTrailingZeros(
      formatRequestPrice(
        props.model,
        options.showRechargePrice,
        options.priceRate,
        options.usdExchangeRate,
        options.selectedGroup,
      ),
    );
    const referencePrice = formatReferencePrice(props.model, "request");
    return (
      <PriceComparison
        currentPrices={[currentPrice]}
        referencePrices={referencePrice ? [referencePrice] : undefined}
        discountPercent={getRequestDiscountPercent(props.model, {
          showRechargePrice: options.showRechargePrice,
          priceRate: options.priceRate,
          usdExchangeRate: options.usdExchangeRate,
          selectedGroup: options.selectedGroup,
        })}
        unit={`/ ${t("request")}`}
      />
    );
  }
  return (
    <span className="block w-full max-w-full min-w-0 space-y-1.5">
      <span
        className={metrics.length > 1 ? "grid grid-cols-2 gap-x-4" : "grid"}
      >
        {metrics.map((metric) => (
          <span
            key={metric.label}
            className="flex min-w-0 flex-col items-start gap-y-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5"
          >
            <span
              className="text-muted-foreground min-w-0 truncate text-xs font-normal"
              title={metric.label}
            >
              {metric.label}
            </span>
            <span
              className="min-w-0 font-mono text-sm break-words whitespace-normal tabular-nums"
              title={metric.value}
            >
              {metric.value}
            </span>
          </span>
        ))}
      </span>
      <span
        className="text-muted-foreground block text-xs font-normal break-words whitespace-normal sm:truncate"
        title={caption}
      >
        {caption}
      </span>
    </span>
  );
}
