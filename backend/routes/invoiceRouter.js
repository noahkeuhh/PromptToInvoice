import express from 'express';

import { requireAuth } from '../middleware/requireAuth.js';
import {
  createInvoice,
  deleteInvoice,
  getInvoiceById,
  getInvoices,
  getNextInvoiceNumber,
  updateInvoice,
} from '../controllers/invoiceController.js';

const invoiceRouter = express.Router();

invoiceRouter.use(requireAuth);

invoiceRouter.get("/", getInvoices);
invoiceRouter.get("/next-number", getNextInvoiceNumber);
invoiceRouter.get("/:id", getInvoiceById);
invoiceRouter.post("/", createInvoice);
invoiceRouter.put("/:id", updateInvoice);
invoiceRouter.delete("/:id", deleteInvoice);

export default invoiceRouter;
