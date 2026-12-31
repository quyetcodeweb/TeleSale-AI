import {
  ApiProperty as Prop,
  ApiPropertyOptional as Opt,
} from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import {
  FieldEntity,
  PositionSource,
  ServiceKind,
  VisitOutcome,
} from "../../generated/prisma/client.js";
import { Page } from "../crm/core.js";

export class Area {
  @Prop() @Matches(/^Khu [A-Z][0-9]{0,2}$/) name!: string;
}
export class Point {
  @Prop() @IsUUID() territoryId!: string;
  @Prop() @Matches(/^Điểm [0-9]{1,6}$/u) label!: string;
  @Prop()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(10.76)
  @Max(10.8)
  lat!: number;
  @Prop()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(106.68)
  @Max(106.72)
  lng!: number;
  @Prop({ enum: PositionSource })
  @IsEnum(PositionSource)
  positionSource!: PositionSource;
  @Opt() @IsOptional() @IsInt() @Min(0) @Max(100000) accuracyM?: number;
}
export const notes = [
  "",
  "Hẹn gọi lại",
  "Muốn tư vấn",
  "Chưa gặp",
  "Cần khảo sát thêm",
  "Không có nhu cầu",
];
export class Visit {
  @Prop() @IsUUID() householdId!: string;
  @Prop() @IsISO8601({ strict: true }) visitedAt!: string;
  @Prop({ enum: VisitOutcome }) @IsEnum(VisitOutcome) outcome!: VisitOutcome;
  @Prop({ enum: ServiceKind, isArray: true })
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsEnum(ServiceKind, { each: true })
  interests!: ServiceKind[];
  @Prop() @IsIn(["UNKNOWN", "A", "B", "OTHER"]) providerSelfReported!: string;
  @Prop({ enum: notes }) @IsIn(notes) fixtureNote!: string;
  @Opt() @IsOptional() @IsISO8601({ strict: true }) appointmentAt?: string;
}
export class Mutation {
  @Prop() @IsUUID() operationId!: string;
  @Prop() @IsUUID() entityId!: string;
  @Prop({ enum: FieldEntity }) @IsEnum(FieldEntity) entityType!: FieldEntity;
  @Prop({ enum: ["CREATE", "UPDATE", "DELETE"] })
  @IsIn(["CREATE", "UPDATE", "DELETE"])
  action!: "CREATE" | "UPDATE" | "DELETE";
  @Prop() @IsInt() @Min(0) @Max(2147483646) baseVersion!: number;
  @Prop({ type: Object }) @IsObject() patch!: Record<string, unknown>;
  @Prop({ type: [String] })
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ArrayMaxSize(8)
  dependsOn!: string[];
}
export class Batch {
  @Prop() @IsUUID() deviceId!: string;
  @Prop({ type: [Mutation] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => Mutation)
  operations!: Mutation[];
}
export class Delta {
  @Opt() @IsOptional() @Matches(/^[0-9]{1,18}$/) cursor = "0";
  @Opt() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit =
    20;
}
export class FieldQuery extends Page {
  @Opt() @IsOptional() @IsUUID() territoryId?: string;
  @Opt() @IsOptional() @IsUUID() householdId?: string;
  @Opt() @IsOptional() @IsString() bbox?: string;
  @Opt({ enum: VisitOutcome })
  @IsOptional()
  @IsEnum(VisitOutcome)
  status?: VisitOutcome;
  @Opt({ enum: ServiceKind })
  @IsOptional()
  @IsEnum(ServiceKind)
  interest?: ServiceKind;
  @Opt()
  @IsOptional()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsISO8601({ strict: true })
  day?: string;
}
export class Direct {
  @Prop() @IsUUID() deviceId!: string;
  @Prop() @IsUUID() operationId!: string;
  @Prop() @IsInt() @Min(0) @Max(2147483646) baseVersion!: number;
  @Prop({ type: Object }) @IsObject() patch!: Record<string, unknown>;
}
export class Create extends Direct {
  @Prop() @IsUUID() entityId!: string;
}
export class Ack {
  @Prop() operationId!: string;
  @Prop() entityId!: string;
  @Prop() version!: number;
  @Prop({ enum: ["APPLIED", "DUPLICATE", "REJECTED", "CONFLICT"] })
  status!: string;
  @Opt() errorCode?: string;
}
