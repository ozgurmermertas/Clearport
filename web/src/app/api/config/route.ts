import { connection } from "next/server";
import { publicConfig } from "@/lib/server/config";

export async function GET() {
  // Ortam değişkenleri derleme anında değil, istek anında okunsun
  await connection();
  return Response.json(publicConfig());
}
