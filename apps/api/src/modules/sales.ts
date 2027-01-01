import { LandingController, CaptureController } from "./capture.js";
import { RewardsController } from "./rewards.js";
import { Module } from "@nestjs/common";
import { ImageryController } from "./field/imagery.js";
import { ContactsController } from "./crm/contacts.js";
import { LeadsController } from "./crm/leads.js";
import { TasksController } from "./followups.js";
import { CatalogController } from "./catalog.js";
import { ReportsController } from "./reports.js";
@Module({
  controllers: [
    ContactsController,
    LandingController,
    CaptureController,
    RewardsController,
    ImageryController,
    LeadsController,
    TasksController,
    CatalogController,
    ReportsController,
  ],
})
export class SalesModule {}
