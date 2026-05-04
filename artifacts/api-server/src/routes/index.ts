import { Router, type IRouter } from "express";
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

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(leadsRouter);
router.use(statsRouter);
router.use(templatesRouter);
router.use(sheetsRouter);
router.use(smsRouter);
router.use(callRouter);
router.use(twilioRouter);
router.use(aiRouter);
router.use(appointmentsRouter);

export default router;
