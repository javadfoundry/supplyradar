import { z } from "zod";

export const MAX_CATEGORY_DEPTH = 8;

const name = z.string().trim().min(1).max(120);
/** Empty form fields mean "none". */
const optionalId = z.preprocess((v) => v || undefined, z.uuid().optional());
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max).optional(),
  );

export const categoryInput = z.object({ name, parentId: optionalId });
export type CategoryInput = z.infer<typeof categoryInput>;
export const categoryUpdateInput = categoryInput.extend({ id: z.uuid() });
export type CategoryUpdateInput = z.infer<typeof categoryUpdateInput>;

export const productInput = z.object({
  name,
  categoryId: optionalId,
  defaultUnit: optionalText(40),
  description: optionalText(2000),
});
export type ProductInput = z.infer<typeof productInput>;
export const productUpdateInput = productInput.extend({ id: z.uuid() });
export type ProductUpdateInput = z.infer<typeof productUpdateInput>;

export const idInput = z.object({ id: z.uuid() });
