import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import leadsRouter from "./leads";
import statsRouter from "./stats";
import templatesRouter from "./templates";
import sheetsRouter from "./sheets";
import smsRouter from "./sms";
import callRouter from "./call";
import twilioRouter from "./twilio";
import aiRouter from "./ai";
import appointmentsRouter from "./appointments";
import { jwtGuard } from "../middleware/rateLimit";

const router: IRouter = Router();

// Public routes — no auth required
router.use(healthRouter);
router.use(authRouter);

// Twilio inbound webhooks are authenticated by Twilio signature, not JWT
router.use(twilioRouter);

// All remaining routes require a valid JWT
router.use((req: Request, res: Response, next: NextFunction) => jwtGuard(req, res, next));

router.use(leadsRouter);
router.use(statsRouter);
router.use(templatesRouter);
router.use(sheetsRouter);
router.use(smsRouter);
router.use(callRouter);
router.use(aiRouter);
router.use(appointmentsRouter);

export default router;
