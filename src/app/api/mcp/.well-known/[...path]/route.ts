import { noOAuthResponse } from "@/lib/api/no-oauth";

export function GET() {
  return noOAuthResponse();
}
