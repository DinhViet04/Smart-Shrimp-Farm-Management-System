import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import {
  SupportTicketPriority,
  SupportTicketScope,
  SupportTicketStatus,
} from '@prisma/client';
import { ToNumber } from '../../../common/validation.js';

export class GetSupportTicketsQueryDto {
  @IsOptional()
  @IsEnum(SupportTicketScope)
  scope?: SupportTicketScope;

  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @IsOptional()
  @IsEnum(SupportTicketPriority)
  priority?: SupportTicketPriority;

  @IsOptional()
  @IsUUID('4')
  workspaceId?: string;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}
