"use client";

import { useState } from "react";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";

export function CityPicker({
  cities,
  emptyLabel,
  selected,
}: {
  cities: { code: string; province: string; name: string }[];
  /** When set, "no city" is offered first, under this label. */
  emptyLabel?: string;
  selected?: string | null;
}) {
  const provinces = [...new Set(cities.map((c) => c.province))];
  const [province, setProvince] = useState(
    cities.find((c) => c.code === selected)?.province ?? provinces[0] ?? "",
  );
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
      <Select
        name="cityCode"
        aria-label={t("projects.city")}
        defaultValue={selected ?? undefined}
        className="w-44"
      >
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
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
