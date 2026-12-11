import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFileStore } from "@/lib/store";
import {
  buildFakeAccessToken,
  createFakeGoogleFetch,
  isFakeGoogleEnabled,
  resetFakeGoogleState,
  resolveGoogleFetch,
  simulateFakeGoogleReply,
} from "./fake-google";
import { connectFakeGoogleFeature, IntegrationError } from "./google";

describe("lib/integrations/fake-google", () => {
  let tmpDir: string;

  before(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "overlap-fake-google-"));
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("is strictly disabled when NODE_ENV === production even if OVERLAP_FAKE_GOOGLE=true", async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevFake = env.OVERLAP_FAKE_GOOGLE;
    const prevSecret = env.AUTH_SECRET;

    try {
      env.NODE_ENV = "production";
      env.OVERLAP_FAKE_GOOGLE = "true";
      env.AUTH_SECRET = "prod-secret-test";

      assert.equal(isFakeGoogleEnabled(), false);
      assert.equal(resolveGoogleFetch(), fetch);

      const store = createFileStore(tmpDir);
      await assert.rejects(
        () =>
          connectFakeGoogleFeature({
            userId: "u-prod",
            userEmail: "u@example.com",
            feature: "gmail",
            store,
          }),
        (err: unknown) => err instanceof IntegrationError
      );

      const replyRes = await simulateFakeGoogleReply({
        threadId: "thr-1",
        stateFilePath: path.join(tmpDir, "fake.json"),
      });
      assert.equal(replyRes.ok, false);

      const fakeFetch = createFakeGoogleFetch(path.join(tmpDir, "fake.json"));
      await assert.rejects(() =>
        fakeFetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
        })
      );
    } finally {
      if (prevNodeEnv === undefined) {
        delete env.NODE_ENV;
      } else {
        env.NODE_ENV = prevNodeEnv;
      }
      if (prevFake === undefined) {
        delete env.OVERLAP_FAKE_GOOGLE;
      } else {
        env.OVERLAP_FAKE_GOOGLE = prevFake;
      }
      if (prevSecret === undefined) {
        delete env.AUTH_SECRET;
      } else {
        env.AUTH_SECRET = prevSecret;
      }
    }
  });

  it("handles fake Gmail send, reply simulation, and Calendar CRUD in non-production", async () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevFake = env.OVERLAP_FAKE_GOOGLE;

    try {
      env.NODE_ENV = "test";
      env.OVERLAP_FAKE_GOOGLE = "true";
      assert.equal(isFakeGoogleEnabled(), true);

      const stateFile = path.join(tmpDir, "fake-state.json");
      await resetFakeGoogleState(stateFile);
      const fakeFetch = createFakeGoogleFetch(stateFile);
      const token = buildFakeAccessToken("fake-user-1");

      // Send Gmail
      const rawMime = Buffer.from(
        "From: dev@overlap.local\r\nTo: founder@example.com\r\nSubject: Hello\r\n\r\nHi!",
        "utf8"
      ).toString("base64url");

      const sendRes = await fakeFetch(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({ raw: rawMime }),
        }
      );
      assert.equal(sendRes.status, 200);
      const sent = (await sendRes.json()) as { id: string; threadId: string };
      assert.ok(sent.id && sent.threadId);

      // Simulate reply
      const sim = await simulateFakeGoogleReply({
        threadId: sent.threadId,
        userId: "fake-user-1",
        from: "founder@example.com",
        stateFilePath: stateFile,
      });
      assert.equal(sim.ok, true);

      // Fetch thread -> 2 messages
      const thrRes = await fakeFetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${sent.threadId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(thrRes.status, 200);
      const thr = (await thrRes.json()) as { messages: Array<{ id: string }> };
      assert.equal(thr.messages.length, 2);

      // Calendar insert, list, patch, delete
      const calInsert = await fakeFetch(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            summary: "Follow up: Harshil (Razorpay)",
            start: { dateTime: "2026-12-15T10:00:00+05:30" },
            end: { dateTime: "2026-12-15T10:15:00+05:30" },
            extendedProperties: { private: { overlapTaskId: "t-1" } },
          }),
        }
      );
      assert.equal(calInsert.status, 200);
      const calEvt = (await calInsert.json()) as { id: string };

      const calList = await fakeFetch(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=2026-12-10T00:00:00Z&timeMax=2026-12-25T00:00:00Z&maxResults=50",
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(calList.status, 200);
      const listed = (await calList.json()) as { items: Array<{ id: string }> };
      assert.equal(listed.items.length, 1);

      const calDelete = await fakeFetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${calEvt.id}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(calDelete.status, 204);
    } finally {
      if (prevNodeEnv === undefined) {
        delete env.NODE_ENV;
      } else {
        env.NODE_ENV = prevNodeEnv;
      }
      if (prevFake === undefined) {
        delete env.OVERLAP_FAKE_GOOGLE;
      } else {
        env.OVERLAP_FAKE_GOOGLE = prevFake;
      }
    }
  });
});
