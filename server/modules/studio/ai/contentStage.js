// Content stage runner: generates the listing copy and saves it to the product.
// The operator can still edit everything afterwards in the content editor.
import { getContent, saveContent } from "../products.js";
import { generateListing } from "./contentAi.js";

export async function runContent(ctx, product) {
  const { listing, usage, model, attempts, remainingIssues } = await generateListing(product, { onProgress: ctx.progress });
  ctx.throwIfCancelled();
  saveContent(product.code, {
    title: listing.title,
    description: listing.description,
    tags: listing.tags,
    altText: listing.altText
  });
  if (!getContent(product.code).complete) throw new Error("AI eksik içerik döndürdü; elle tamamla ya da tekrar dene.");
  ctx.progress(1, `${usage.inputTokens + usage.outputTokens} token · ${attempts} istek`);
  return { source: "ai", model, attempts, usage, issues: remainingIssues, generatedAt: new Date().toISOString() };
}
