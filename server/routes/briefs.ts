import { Router } from "../router.ts";
import { z } from "zod";
import type { Store } from "../db.ts";
import { BriefService } from "../briefs.ts";
import {
  BriefEditError,
  BriefEditSchema,
} from "../../shared/feature-brief.ts";

const idSchema = z.string().min(1).max(120);
const draftSchema = z
  .object({ topic: z.string().trim().min(2).max(300) })
  .strict();
const promoteSchema = z
  .object({
    requirementIds: z.array(z.string().min(1).max(20)).min(1).max(20),
  })
  .strict();

export function briefRoutes(store: Store) {
  const router = Router();
  const service = new BriefService(store);

  router.get("/briefs", (_req, res) => {
    res.json(service.list());
  });

  router.post("/briefs/draft", (req, res) => {
    const body = draftSchema.parse(req.body);
    const detail = service.draft(body.topic);
    res.status(201).json(detail);
  });

  router.get("/briefs/:id", (req, res) => {
    const id = idSchema.parse(req.params.id);
    const detail = service.get(id);
    if (!detail) return res.status(404).json({ error: "Brief not found" });
    res.json(detail);
  });

  router.put("/briefs/:id", (req, res) => {
    const id = idSchema.parse(req.params.id);
    const body = BriefEditSchema.parse(req.body);
    try {
      const detail = service.update(id, body);
      if (!detail) return res.status(404).json({ error: "Brief not found" });
      res.json(detail);
    } catch (error) {
      if (error instanceof BriefEditError)
        return res.status(400).json({ error: error.message });
      throw error;
    }
  });

  router.post("/briefs/:id/tickets", (req, res) => {
    const id = idSchema.parse(req.params.id);
    const body = promoteSchema.parse(req.body);
    if (!service.get(id)) return res.status(404).json({ error: "Brief not found" });
    try {
      const result = service.promote(id, body.requirementIds);
      if (!result) return res.status(404).json({ error: "Brief not found" });
      res.status(result.created > 0 ? 201 : 200).json(result.detail);
    } catch (error) {
      if (error instanceof BriefEditError)
        return res.status(400).json({ error: error.message });
      throw error;
    }
  });

  router.delete("/briefs/:id", (req, res) => {
    const id = idSchema.parse(req.params.id);
    if (!service.delete(id))
      return res.status(404).json({ error: "Brief not found" });
    res.json({ ok: true });
  });

  return router;
}
