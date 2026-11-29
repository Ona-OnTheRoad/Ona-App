import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: getUserMock },
  })),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: vi.fn(() => "https://proj.supabase.co"),
  getSupabaseAnonKey: vi.fn(() => "anon-key"),
  isSupabaseAdminConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: vi.fn(),
}));

import { isSupabaseAdminConfigured } from "@/lib/supabase/env";
import { createServiceSupabase } from "@/lib/supabase/server";
import { POST } from "@/app/api/profile/upload-avatar/route";

const VALID_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function postReq(body: unknown) {
  return new Request("https://ona.test/api/profile/upload-avatar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeAdminSb(opts?: {
  uploadErr?: { message: string } | null;
  dbErr?: { message: string } | null;
}) {
  const upload = vi.fn(async () => ({ error: opts?.uploadErr ?? null }));
  const eq = vi.fn(async () => ({ error: opts?.dbErr ?? null }));
  const update = vi.fn(() => ({ eq }));
  const sb = {
    storage: { from: vi.fn(() => ({ upload })) },
    from: vi.fn(() => ({ update })),
  };
  vi.mocked(createServiceSupabase).mockReturnValue(sb as never);
  return { sb, upload, update, eq };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isSupabaseAdminConfigured).mockReturnValue(true);
  getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
});

describe("POST /api/profile/upload-avatar", () => {
  it("uploads to storage, persists avatar_url in profiles, and returns the public URL", async () => {
    const { sb, upload, update, eq } = makeAdminSb();
    const res = await POST(
      postReq({ accessToken: "tok-123", imageDataUrl: VALID_PNG }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.url).toMatch(
      /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/public\/avatars\/user-1\/[a-f0-9]+\.png$/,
    );
    expect(sb.storage.from).toHaveBeenCalledWith("avatars");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(sb.from).toHaveBeenCalledWith("profiles");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ avatar_url: body.data.url }),
    );
    expect(eq).toHaveBeenCalledWith("id", "user-1");
  });

  it("returns 500 when saving avatar_url to profiles fails", async () => {
    makeAdminSb({ dbErr: { message: "db write failed" } });
    const res = await POST(
      postReq({ accessToken: "tok-123", imageDataUrl: VALID_PNG }),
    );
    expect(res.status).toBe(500);
  });

  it("returns 401 when the session token is expired or invalid", async () => {
    getUserMock.mockResolvedValue({
      data: { user: null },
      error: { message: "invalid jwt" },
    });
    const res = await POST(
      postReq({ accessToken: "expired", imageDataUrl: VALID_PNG }),
    );
    expect(res.status).toBe(401);
    expect(createServiceSupabase).not.toHaveBeenCalled();
  });
});
