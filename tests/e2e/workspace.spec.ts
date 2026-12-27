import { test, expect, type Page, type Locator } from "@playwright/test";
async function signIn(page: Page, account = "owner") {
  await page.goto("/login");
  await page.getByRole("combobox", { name: "Demo account", exact: true }).selectOption(account);
  await page.getByLabel(/^Password/).fill("Shield-Demo-2026!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(
    account.startsWith("customer") ? /\/portal\// : /\/w\//,
  );
}
test("workspace switch and responsive navigation", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const urls = [
    "",
    "/scans",
    "/scans/new",
    "/consents",
    "/requests",
    "/requests/new",
    "/incidents",
    "/incidents/new",
    "/notices",
    "/notices/new",
    "/readiness",
    "/reports",
    "/audit",
    "/settings",
  ];
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const url of urls) {
      await page.goto("/w/nilgiri-supply" + url);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Loading records…" })).toHaveCount(0);
      await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      if (width === 390 && url === "/requests") {
        const requestTable = page.getByRole("region", { name: "Record table" });
        await expect(requestTable.getByRole("columnheader", { name: "Status" })).toBeVisible();
        expect(await requestTable.evaluate((table) => table.scrollWidth <= table.clientWidth)).toBeTruthy();
      }
      await page.screenshot({
        path: test
          .info()
          .outputPath(
            String(width) + (url.replaceAll("/", "-") || "-overview") + ".png",
          ),
        fullPage: true,
      });
    }
  }
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Menu", exact: true }),
  ).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("combobox", { name: "Workspace", exact: true })
    .selectOption("konkan-studio");
  await expect(page).toHaveURL(/konkan-studio/);
  await expect(
    page.getByRole("link", { name: "Settings", exact: true }),
  ).toHaveCount(0);
});
test("local scan traffic, aggregate save and refresh", async ({ page }) => {
  await signIn(page);
  await page.goto("/w/nilgiri-supply/scans/new");
  const bodies: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "GET") bodies.push(req.postData() || "");
  });
  await page
    .getByLabel("CSV file")
    .setInputFiles({
      name: "private-canary.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        'contact,comment\none@example.test,"quoted, text"\ntwo@example.test,no identifier\n,empty contact',
      ),
    });
  await expect(page.getByText("3 rows processed · 2 columns")).toBeVisible();
  expect(bodies).toHaveLength(0);
  await page.route("**/api/v1/workspaces/*/scans", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Save results" }).click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("3 rows processed · 2 columns")).toBeVisible();
  await page.getByRole("button", { name: "Save results" }).click();
  await expect(page.locator("h1")).toContainText("SCN-");
  expect(JSON.parse(bodies.at(-1)!)).toEqual({
    row_count: 3,
    column_count: 2,
    detector_version: "1.0",
    findings: [{ column_index: 1, detector: "email", match_count: 2 }],
  });
  await page.reload();
  await page.getByText("Column 1 · Email · Open").click();
  await page.getByRole("combobox", { name: "Disposition", exact: true }).selectOption("addressed");
  await page.getByRole("combobox", { name: "Reason", exact: true }).selectOption("removed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.locator("td").getByText("Addressed", { exact: true }),
  ).toBeVisible();
});
test("customer request is tracked and can be withdrawn", async ({ page }) => {
  await signIn(page, "customer");
  await page.goto("/portal/nilgiri-supply/requests/new");
  await page.getByRole("combobox", { name: "Request type", exact: true }).selectOption("correction");
  await page
    .getByLabel("Request details")
    .fill("Update the synthetic preference.");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.locator("h1")).toContainText("REQ-");
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.locator(".status")).toHaveText("Withdrawn");
});

const staffHome = "/w/nilgiri-supply";
const customerHome = "/portal/nilgiri-supply";

async function selectEvidence(section: Locator, reference: string) {
  const select = section.getByRole("combobox", { name: "Evidence record", exact: true });
  const option = select.locator("option").filter({ hasText: reference + " · Revision " });
  await expect(option).toHaveCount(1);
  await select.selectOption(await option.getAttribute("value") ?? "");
}

async function publishDraft(page: Page) {
  await page.getByRole("button", { name: "Run local checks" }).click();
  await expect(page.getByRole("button", { name: "Record outcome" })).toHaveCount(6);
  for (let index = 0; index < 6; index++) {
    const check = page.locator(".rowform").filter({
      has: page.getByRole("button", { name: "Record outcome" }),
    }).nth(index);
    await check.getByRole("combobox", { name: "Review outcome", exact: true }).selectOption("accepted");
    await check.getByRole("button", { name: "Record outcome" }).click();
    await expect(check.locator("h3 .status")).toHaveText("Accepted");
  }
  await page.getByRole("button", { name: "Publish notice" }).click();
  await expect(page.locator(".pagehead .status")).toHaveText("Published");
}

test("publish a notice, record separate decisions and withdraw after supersession", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const customerContext = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const customer = await customerContext.newPage();
    const key = "acceptance-" + crypto.randomUUID();
    const grantPurpose = "Send synthetic event reminders " + key.slice(-8);
    const refusePurpose = "Send synthetic follow-up alerts " + key.slice(-8);

    await signIn(page);
    await page.goto(staffHome + "/notices/new");
    await page.getByLabel("Organization contact").fill("privacy@example.test");
    await page.getByLabel("Notice text").fill(
      "We use personal data such as email addresses for the purpose of reminders and alerts. " +
      "You may withdraw optional permissions, request access, correction or erasure, " +
      "and contact the grievance desk at privacy@example.test. You may lodge a complaint with the Data Protection Board.",
    );
    await page.getByRole("button", { name: "Add purpose" }).click();
    for (const [index, description] of [grantPurpose, refusePurpose].entries()) {
      const purpose = page.getByRole("group", { name: "Purpose " + (index + 1), exact: true });
      await purpose.getByLabel("Stable purpose key").fill(key + "-" + index);
      await purpose.getByLabel("Purpose wording").fill(description);
      await purpose.getByLabel("Data categories", { exact: true }).fill("Email address");
    }
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Privacy notice v\d+/);
    await publishDraft(page);
    const version = (await page.getByRole("heading", { level: 1 }).innerText()).match(/v\d+/)![0];

    await page.goto(staffHome + "/readiness");
    const readiness = page.getByText(/Published notice ·/);
    await readiness.click();
    const evidence = page.locator("details").filter({ has: readiness });
    await selectEvidence(evidence, "Notice " + version);
    await evidence.getByRole("button", { name: "Confirm evidence" }).click();
    await expect(readiness).toContainText("Confirmed");

    await signIn(customer, "customer-two");
    await customer.goto(customerHome);
    for (const [description, action, result] of [
      [grantPurpose, "Grant permission", "Grant recorded"],
      [refusePurpose, "Refuse permission", "Refuse recorded"],
    ]) {
      const group = customer.getByRole("group", { name: "Decision for " + description, exact: true });
      await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
      await group.getByRole("radio", { name: action }).check();
      await group.locator("..").getByRole("button", { name: "Record decision" }).click();
      await expect(customer.locator("div[role=status]")).toContainText(result);
    }

    await page.goto(staffHome + "/notices");
    await page.getByRole("link", { name: "Privacy notice " + version, exact: true }).click();
    await page.getByText("Create a new draft from this version", { exact: true }).click();
    await page.getByRole("button", { name: "Create draft" }).click();
    await page.getByRole("button", { name: "Run local checks" }).waitFor();
    await publishDraft(page);
    await page.goto(staffHome + "/readiness");
    await expect(readiness).toContainText("Needs review");

    await customer.reload();
    const currentGrant = customer.locator(".rowform").filter({
      has: customer.getByRole("button", { name: "Withdraw", exact: true }),
      hasText: grantPurpose,
    });
    await expect(currentGrant).toContainText("Notice " + version);
    await currentGrant.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(customer.locator("div[role=status]")).toContainText("Withdraw recorded");
    const receipt = (await customer.locator("div[role=status]").innerText()).match(/RCT-[A-Z0-9]+/)![0];
    await page.goto(staffHome + "/consents");
    await expect(page.getByRole("row").filter({ hasText: receipt })).toContainText("Pending");
  } finally {
    await customerContext.close();
  }
});

test("staff complete a verified correction and the customer sees the public response", async ({ page, browser }) => {
  const customerContext = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const customer = await customerContext.newPage();
    await signIn(customer, "customer");
    await customer.goto(customerHome + "/requests/new");
    await customer.getByRole("combobox", { name: "Request type", exact: true }).selectOption("correction");
    await customer.getByLabel("Request details").fill("Correct the synthetic delivery preference.");
    await customer.getByRole("button", { name: "Submit request" }).click();
    const heading = customer.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(/^REQ-/);
    const reference = await heading.innerText();

    await signIn(page, "operator");
    await page.goto(staffHome + "/requests");
    await page.getByLabel("Reference", { exact: true }).fill(reference);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page.getByRole("link", { name: reference, exact: true }).click();

    const status = page.locator(".status");
    const save = page.getByRole("button", { name: "Save changes" });
    await page.getByRole("combobox", { name: "Assigned operator", exact: true }).selectOption({ label: "Priya Sen" });
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("verifying");
    await save.click();
    await expect(status).toHaveText("Verifying");
    await page.getByLabel(/I verified identity and authority/).check();
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("in_review");
    await save.click();
    await expect(status).toHaveText("In review");

    const publicResponse = "Your synthetic delivery preference has been updated.";
    const privateNote = "Synthetic private operator note.";
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("completed");
    await page.getByLabel("Internal note").fill(privateNote);
    await page.getByLabel("Customer response").fill(publicResponse);
    await page.getByLabel("Action evidence reference").fill("QA-CORRECTION");
    await save.click();
    await expect(status).toHaveText("Completed");
    await customer.reload();
    await expect(customer.locator(".status")).toHaveText("Completed");
    await expect(customer.getByText(publicResponse)).toBeVisible();
    await expect(customer.getByText(privateNote)).toHaveCount(0);
    await expect(customer.getByText("QA-CORRECTION")).toHaveCount(0);
  } finally {
    await customerContext.close();
  }
});

test("close an incident exercise, confirm evidence, and download the activity PDF", async ({ page }) => {
  await signIn(page);
  await page.goto(staffHome + "/incidents/new");
  await page.getByRole("combobox", { name: "Owner", exact: true }).selectOption({ label: "Anika Rao" });
  await page.getByLabel("Scope summary").fill("Synthetic exercise for a misdirected report.");
  await page.getByLabel("This is an incident response exercise").check();
  await page.getByRole("button", { name: "Record incident" }).click();

  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(/^INC-/);
  const reference = await heading.innerText();
  const state = page.locator(".status").first();
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("contained");
  await page.getByLabel("Containment actions").fill("Separated synthetic test records.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(state).toHaveText("Contained");

  for (const audience of ["Data Protection Board", "Affected people"]) {
    const decision = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: audience }) });
    await decision.locator("summary").click();
    await decision.getByRole("combobox", { name: "Applicability", exact: true }).selectOption("not_applicable");
    await decision.getByLabel("Decision rationale").fill("This was a synthetic exercise.");
    await decision.getByRole("button", { name: "Save decision" }).click();
    await expect(decision.locator("summary")).toContainText("Not applicable");
  }

  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("closed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(state).toHaveText("Closed");

  await page.goto(staffHome + "/readiness");
  const readiness = page.locator("details").filter({
    has: page.locator("summary").filter({ hasText: "Incident response exercise" }),
  });
  await readiness.locator("summary").click();
  await selectEvidence(readiness, reference);
  const confirmationReload = page.waitForEvent("framenavigated", {
    predicate: (frame) => frame === page.mainFrame(),
  });
  await readiness.getByRole("button", { name: "Confirm evidence" }).click();
  await confirmationReload;
  await expect(readiness.locator("summary")).toContainText("Confirmed");
  await readiness.locator("summary").click();
  await expect(readiness.getByText("Linked evidence · " + reference, { exact: false })).toBeVisible();

  await page.goto(staffHome + "/reports");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const report = await download;
  expect(report.suggestedFilename()).toBe("dpdp-activity.pdf");
  expect(await report.failure()).toBeNull();
});

test("a lost session returns staff to sign-in and preserves the destination", async ({ page }) => {
  await signIn(page);
  await page.context().clearCookies();
  await page.goto(staffHome + "/requests");
  await expect(page).toHaveURL(/\/login\?return=/);
  await page.getByRole("combobox", { name: "Demo account", exact: true }).selectOption("owner");
  await page.getByLabel(/^Password/).fill("Shield-Demo-2026!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(staffHome + "/requests");
  await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
});
