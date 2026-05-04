import { Router, type IRouter } from "express";
import healthRouter from "./health";
import smsRouter from "./sms";
import callRouter from "./call";
import twilioRouter from "./twilio";
import aiRouter from "./ai";
import appointmentsRouter from "./appointments";

const router: IRouter = Router();

router.use(healthRouter);
router.use(smsRouter);
router.use(callRouter);
router.use(twilioRouter);
router.use(aiRouter);
router.use(appointmentsRouter);

export default router;
