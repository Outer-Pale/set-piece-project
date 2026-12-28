import type { RouteDeclaration } from "@outer-pale/chassis-http";
import { changeExample, createExample, deleteExample, listExamples, listHolders, readExample, shareExample, unshareExample } from "./example.ts";
import { listOwned, transferExample } from "./transfer.ts";

/** Every route of the service. `chassis openapi export --routes src/routes/index.ts` reads this list. */
export const routes: RouteDeclaration[] = [listExamples, readExample, createExample, changeExample, deleteExample, listHolders, shareExample, unshareExample, listOwned, transferExample];
