import path from "node:path";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { jest } from "@jest/globals";
import fetchMock from "fetch-mock";

import { createLambdaFunction, Probot, ProbotOctokit } from "../index.js";
import app from "./fixtures/app.js";

const payload = readFileSync(
  new URL("./fixtures/push.json", import.meta.url),
  "utf8",
);
const signature = `sha256=${createHmac("sha256", "webhooksecret123")
  .update(payload)
  .digest("hex")}`;

const wasCommentCreated = () =>
  fetchMock.callHistory
    .calls({
      url: "https://api.github.com/repos/probot/adapter-adapter-aws-lambda-serverless/commits/headcommitsha123/comments",
      method: "POST",
    })
    .some(
      ({ options }) =>
        JSON.parse(options.body).body ===
        `Hello from test${path.sep}fixtures${path.sep}app.js`,
    );

describe("@probot/adapter-aws-lambda-serverless", () => {
  let probot;

  beforeEach(() => {
    fetchMock.mockGlobal();
    probot = new Probot({
      githubToken: "test",
      // Disable throttling & retrying requests for easier testing
      Octokit: ProbotOctokit.defaults({
        retry: { enabled: false },
        throttle: { enabled: false },
      }),
      secret: "webhooksecret123",
    });
  });

  afterEach(() => {
    fetchMock.hardReset();
  });

  test("happy path", async () => {
    const fn = createLambdaFunction(app, { probot });

    fetchMock.postOnce(
      {
        url: "https://api.github.com/repos/probot/adapter-adapter-aws-lambda-serverless/commits/headcommitsha123/comments",
      },
      {
        body: {},
        status: 201,
      },
    );

    const context = {};
    const event = {
      headers: {
        "x-github-delivery": "eventid123",
        "x-github-event": "push",
        "x-hub-signature": signature,
      },
      body: payload,
    };

    await fn(event, context);

    expect(wasCommentCreated()).toBe(true);
  });

  test("lowercase request headers", async () => {
    const fn = createLambdaFunction(app, { probot });

    fetchMock.postOnce(
      {
        url: "https://api.github.com/repos/probot/adapter-adapter-aws-lambda-serverless/commits/headcommitsha123/comments",
      },
      {
        body: {},
        status: 201,
      },
    );

    const context = {};
    const event = {
      headers: {
        "x-github-delivery": "eventid123",
        "x-github-event": "push",
        "x-hub-signature": signature,
      },
      body: payload,
    };

    await fn(event, context);

    expect(wasCommentCreated()).toBe(true);
  });

  test("GitHub request headers", async () => {
    const fn = createLambdaFunction(app, { probot });

    fetchMock.postOnce(
      {
        url: "https://api.github.com/repos/probot/adapter-adapter-aws-lambda-serverless/commits/headcommitsha123/comments",
      },
      {
        body: {},
        status: 201,
      },
    );

    const context = {};
    const event = {
      headers: {
        "X-Github-Delivery": "eventid123",
        "X-Github-Event": "push",
        "X-Hub-Signature": signature,
      },
      body: payload,
    };

    await fn(event, context);

    expect(wasCommentCreated()).toBe(true);
  });

  test("camelcase request headers (#62)", async () => {
    const fn = createLambdaFunction(app, { probot });

    fetchMock.postOnce(
      {
        url: "https://api.github.com/repos/probot/adapter-adapter-aws-lambda-serverless/commits/headcommitsha123/comments",
      },
      {
        body: {},
        status: 201,
      },
    );

    const context = {};
    const event = {
      headers: {
        "X-Github-Delivery": "EventId123",
        "X-Github-Event": "push",
        "X-Hub-Signature": signature,
      },
      body: payload,
    };

    await fn(event, context);

    expect(wasCommentCreated()).toBe(true);
  });

  test.each([
    [
      { "X-GitHub-Event": "push", "X-Hub-Signature-256": signature },
      "X-GitHub-Delivery",
    ],
    [
      { "X-GitHub-Delivery": "eventid123", "X-Hub-Signature": signature },
      "X-GitHub-Event",
    ],
    [
      { "X-GitHub-Delivery": "eventid123", "X-GitHub-Event": "push" },
      "X-Hub-Signature-256 or X-Hub-Signature",
    ],
    [
      {
        "X-GitHub-Delivery": "",
        "X-GitHub-Event": "push",
        "X-Hub-Signature-256": signature,
      },
      "X-GitHub-Delivery",
    ],
    [
      undefined,
      "X-GitHub-Delivery, X-GitHub-Event, X-Hub-Signature-256 or X-Hub-Signature",
    ],
    [
      null,
      "X-GitHub-Delivery, X-GitHub-Event, X-Hub-Signature-256 or X-Hub-Signature",
    ],
  ])(
    "returns a helpful error for missing headers (%s)",
    async (headers, missing) => {
      const verifyAndReceive = jest.spyOn(probot.webhooks, "verifyAndReceive");
      const fn = createLambdaFunction(app, { probot });

      const response = await fn({ headers, body: payload }, {});

      expect(response.statusCode).toBe(400);
      expect(response.headers).toEqual({ "Content-Type": "application/json" });
      expect(JSON.parse(response.body)).toEqual({
        error: `Missing required headers: ${missing}`,
        documentation_url:
          "https://docs.aws.amazon.com/lambda/latest/dg/monitoring-cloudwatchlogs.html",
      });
      expect(verifyAndReceive).not.toHaveBeenCalled();
    },
  );

  test("accepts the SHA-256 signature header and prefers it over the legacy header", async () => {
    const verifyAndReceive = jest.spyOn(probot.webhooks, "verifyAndReceive");
    const fn = createLambdaFunction(() => {}, { probot });

    const response = await fn(
      {
        headers: {
          "X-GitHub-Delivery": "eventid123",
          "X-GitHub-Event": "push",
          "X-Hub-Signature-256": signature,
          "X-Hub-Signature": "invalid",
        },
        body: payload,
      },
      {},
    );

    expect(response.statusCode).toBe(200);
    expect(verifyAndReceive).toHaveBeenCalledWith(
      expect.objectContaining({ signature }),
    );
  });

  test("still rejects an invalid signature", async () => {
    const fn = createLambdaFunction(() => {}, { probot });

    await expect(
      fn(
        {
          headers: {
            "X-GitHub-Delivery": "eventid123",
            "X-GitHub-Event": "push",
            "X-Hub-Signature-256": "sha256=invalid",
          },
          body: payload,
        },
        {},
      ),
    ).rejects.toThrow();
  });

  test("waits for application loading and only loads once", async () => {
    let loads = 0;
    const fn = createLambdaFunction(
      async () => {
        await Promise.resolve();
        loads++;
      },
      { probot },
    );

    const event = { httpMethod: "GET", path: "/probot" };
    const responses = await Promise.all([fn(event, {}), fn(event, {})]);

    expect(loads).toBe(1);
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain("Welcome to Probot!");
    }
  });

  test("propagates application loading failures", async () => {
    const error = new Error("App failed to load");
    const fn = createLambdaFunction(
      async () => {
        throw error;
      },
      { probot },
    );

    await expect(fn({ httpMethod: "GET", path: "/probot" }, {})).rejects.toBe(
      error,
    );
  });
});
