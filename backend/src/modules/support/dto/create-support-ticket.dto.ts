import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { SupportTicketPriority, SupportTicketScope } from '@prisma/client';
import { NotBlank } from '../../../common/validation.js';

export class CreateSupportTicketDto {
  @IsEnum(SupportTicketScope)
  scope: SupportTicketScope = SupportTicketScope.WORKSPACE;

  @ValidateIf(
    (dto: CreateSupportTicketDto) => dto.scope === SupportTicketScope.WORKSPACE,
  )
  @IsOptional()
  @IsUUID()
  workspaceId?: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(160)
  subject: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(5000)
  description: string;

  @IsEnum(SupportTicketPriority)
  priority: SupportTicketPriority = SupportTicketPriority.MEDIUM;
}
