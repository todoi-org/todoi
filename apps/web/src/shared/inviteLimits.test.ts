import { describe, expect, it } from "vitest";

import { inviteNotEmailedMessage } from "./inviteLimits";

describe("inviteLimits", () => {
  it("tells the inviter which limit kept the invite from being emailed", () => {
    expect(inviteNotEmailedMessage("inviter-limit")).toBe("Todoi has sent 50 invite emails for you in the last 24 hours, the most per account.");
    // Not how many: others' invites to the address aren't the inviter's to know
    expect(inviteNotEmailedMessage("address-limit")).toBe("This address got several invite emails from Todoi in the last 7 days.");
  });
});
