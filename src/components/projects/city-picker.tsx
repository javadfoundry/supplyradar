"use client";

import { useState } from "react";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";

export function CityPicker({
  cities,
  optional = false,
}: {
  cities: { code: string; province: string; name: string }[];
  /** Offer "no city" as the first choice. */
  optional?: boolean;
}) {
  const provinces = [...new Set(cities.map((c) => c.province))];
  const [province, setProvince] = useState(provinces[0] ?? "");
  return (
    <>
      <Select
        aria-label={t("projects.province")}
        value={province}
        onChange={(e) => setProvince(e.target.value)}
        className="w-44"
      >
        {provinces.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </Select>
      <Select name="cityCode" aria-label={t("projects.city")} className="w-44">
        {optional ? <option value="">{t("suppliers.any")}</option> : null}
        {cities
          .filter((c) => c.province === province)
          .map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
      </Select>
    </>
  );
}
