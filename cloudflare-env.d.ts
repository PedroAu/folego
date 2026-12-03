declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    PLUGGY_CLIENT_ID?: string;
    PLUGGY_CLIENT_SECRET?: string;
    PLUGGY_PERSONAL_ITEM_IDS?: string;
    PLUGGY_OWNER_USER_ID?: string;
  }
}
