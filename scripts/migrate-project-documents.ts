import { readFile } from "node:fs/promises";
import { pool } from "../server/db";

if (process.env.NODE_ENV === "production" && process.env.CONFIRM_PROJECT_DOCUMENTS_MIGRATION !== "yes") {
  throw new Error("Obtain production authorization before applying the additive document-history migration.");
}
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('studio-project-documents-migration'))");
  await client.query(await readFile(new URL("./migrate-project-documents.sql", import.meta.url), "utf8"));
  await client.query("COMMIT");
  console.log("Document history ready; existing proposals, fees, contracts and invoices preserved.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
