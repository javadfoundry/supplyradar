import { CategorySection } from "@/components/catalog/category-section";
import { ProductSection } from "@/components/catalog/product-section";
import { t } from "@/i18n";
import { listCategories, listProducts } from "@/modules/catalog";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import {
  createCategoryAction,
  createProductAction,
  deleteCategoryAction,
  deleteProductAction,
  updateCategoryAction,
  updateProductAction,
} from "../../catalog-actions";

export default async function CatalogPage() {
  const { ctx } = await requireViewer();
  const database = getDatabase();
  const [categories, products] = await Promise.all([
    listCategories(database, ctx),
    listProducts(database, ctx),
  ]);
  const canEdit = can(ctx, "project:update");
  return (
    <div className="space-y-8">
      <h1 className="text-xl font-bold">{t("catalog.title")}</h1>
      <CategorySection
        categories={categories}
        canEdit={canEdit}
        actions={{
          create: createCategoryAction,
          update: updateCategoryAction,
          remove: deleteCategoryAction,
        }}
      />
      <ProductSection
        products={products}
        categories={categories}
        canEdit={canEdit}
        actions={{
          create: createProductAction,
          update: updateProductAction,
          remove: deleteProductAction,
        }}
      />
    </div>
  );
}
