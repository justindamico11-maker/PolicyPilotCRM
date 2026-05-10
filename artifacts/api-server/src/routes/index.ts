import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { getAuth } from "@clerk/express";
import healthRouter from "./health";
import leadsRouter from "./leads";
import statsRouter from "./stats";
import templatesRouter from "./templates";
import sheetsRouter from "./sheets";
import smsRouter from "./sms";
import callRouter from "./call";
import twilioRouter from "./twilio";
import sendblueRouter from "./sendblue";
import aiRouter from "./ai";
import appointmentsRouter from "./appointments";
import googleCalendarRouter, { publicGoogleCalendarRouter } from "./googleCalendar";
import activityRouter from "./activity";
import teamsRouter from "./teams";
import notesRouter from "./notes";
import leadTasksRouter from "./leadTasks";
import scriptsRouter from "./scripts";
import callsRouter from "./calls";
import usersRouter from "./users";
import notificationsRouter from "./notifications";
import aiDraftsRouter from "./aiDrafts";
import messagesRouter from "./messages";
import dashboardRouter from "./dashboard";
import leadSpendRouter from "./lead_spend";
import gmailRouter, { publicGmailRouter } from "./gmail";
import leadInsuranceRouter from "./lead_insurance";
import leadMedicalConditionsRouter from "./lead_medical_conditions";
import linksRouter from "./links";
import timeRouter from "./time";
import stateLicensesRouter from "./stateLicenses";
import storageRouter from "./storage";
import exportRouter from "./export";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const router: IRouter = Router();

router.use(healthRouter);

router.use(twilioRouter);
router.use(sendblueRouter);
// Google's OAuth callback has no Authorization header, so its route
// must be registered before the global requireAuth gate. CSRF is
// covered by the HMAC-signed `state` we issued in /oauth/url.
router.use(publicGoogleCalendarRouter);
router.use(publicGmailRouter);

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) {
    req.log.warn(
      {
        url: req.url,
        hasAuthHeader: Boolean(req.headers.authorization),
        hasCookie: Boolean(req.headers.cookie),
        cookieNames: req.headers.cookie
          ? req.headers.cookie.split(";").map((c) => c.split("=")[0].trim())
          : [],
        origin: req.headers.origin,
        host: req.headers.host,
        xForwardedHost: req.headers["x-forwarded-host"],
        xForwardedProto: req.headers["x-forwarded-proto"],
        clerkAuthStatus: auth?.sessionClaims ? "has-claims" : "no-claims",
        authObj: auth ? { userId: auth.userId, sessionId: auth.sessionId } : null,
      },
      "auth-debug: 401 — no userId from getAuth(req)",
    );
    res.status(401).json({ error: "Unauthorized — please sign in" });
    return;
  }
  req.userId = userId;
  next();
}

router.use(requireAuth);

router.use(leadsRouter);
router.use(statsRouter);
router.use(templatesRouter);
router.use(sheetsRouter);
router.use(smsRouter);
router.use(callRouter);
router.use(aiRouter);
router.use(appointmentsRouter);
router.use(googleCalendarRouter);
router.use(activityRouter);
router.use(teamsRouter);
router.use(notesRouter);
router.use(leadTasksRouter);
router.use(scriptsRouter);
router.use(callsRouter);
router.use(usersRouter);
router.use(notificationsRouter);
router.use(aiDraftsRouter);
router.use(messagesRouter);
router.use(dashboardRouter);
router.use(leadSpendRouter);
router.use(gmailRouter);
router.use(leadInsuranceRouter);
router.use(leadMedicalConditionsRouter);
router.use(linksRouter);
router.use(timeRouter);
router.use(stateLicensesRouter);
router.use(storageRouter);
router.use(exportRouter);

export default router;
