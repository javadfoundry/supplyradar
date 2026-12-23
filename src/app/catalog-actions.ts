"use server";

import type { MessageKey } from "@/i18n";
import {
  categoryInput,
  categoryUpdateInput,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  idInput,
  productInput,
  productUpdateInput,
  updateCategory,
  updateProduct,
} from "@/modules/catalog";
import type { FormState } from "./form-state";
import { runAction } from "./run-action";

const fields = (data: FormData) => Object.fromEntries(data);
const options = (conflict: MessageKey) => ({ revalidate: "/catalog", conflict });

export async function createCategoryAction(_: FormState, data: FormData): Promise<FormState> {
  const input = categoryInput.safeParse(fields(data));
  return runAction(input, createCategory, options("catalog.duplicateCategory"));
}

export async function updateCategoryAction(_: FormState, data: FormData): Promise<FormState> {
  const input = categoryUpdateInput.safeParse(fields(data));
  return runAction(input, updateCategory, options("catalog.duplicateCategory"));
}

export async function deleteCategoryAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    idInput.safeParse(fields(data)),
    (database, ctx, { id }) => deleteCategory(database, ctx, id),
    options("catalog.categoryInUse"),
  );
}

export async function createProductAction(_: FormState, data: FormData): Promise<FormState> {
  const input = productInput.safeParse(fields(data));
  return runAction(input, createProduct, options("catalog.duplicateProduct"));
}

export async function updateProductAction(_: FormState, data: FormData): Promise<FormState> {
  const input = productUpdateInput.safeParse(fields(data));
  return runAction(input, updateProduct, options("catalog.duplicateProduct"));
}

export async function deleteProductAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    idInput.safeParse(fields(data)),
    (database, ctx, { id }) => deleteProduct(database, ctx, id),
    options("catalog.productInUse"),
  );
}
