import { Router } from "express";
import { logger } from "../lib/logger";

const router = Router();

// Inbound call webhook — forward to agent's real phone
router.post("/twilio/voice", (req, res) => {
  const agentPhone = process.env["AGENT_PHONE_NUMBER"];

  if (!agentPhone) {
    logger.warn("AGENT_PHONE_NUMBER not set — inbound call cannot be forwarded");
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>This number is not yet configured. Please contact the agent directly.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  logger.info({ from: req.body?.From }, "Inbound call — forwarding to agent");
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="30" callerId="${req.body?.To ?? process.env["TWILIO_FROM_NUMBER"] ?? ""}">
    <Number>${agentPhone}</Number>
  </Dial>
</Response>`;
  res.type("text/xml").send(twiml);
});

// Bridged call connect — agent answered, now connect to lead
router.post("/twilio/connect", (req, res) => {
  const leadPhone = req.query["leadPhone"] as string;

  if (!leadPhone) {
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Error: No lead phone number provided.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  logger.info({ leadPhone }, "Agent answered — connecting to lead");
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Connecting you to your lead now.</Say>
  <Dial timeout="30">
    <Number>${leadPhone}</Number>
  </Dial>
</Response>`;
  res.type("text/xml").send(twiml);
});

export default router;
