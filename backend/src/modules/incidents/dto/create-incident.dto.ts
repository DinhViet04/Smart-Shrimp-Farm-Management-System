import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class CreateIncidentDto {
  @IsOptional()
  @IsUUID('4')
  cropId?: string;

  @IsOptional()
  @IsUUID('4')
  pondId?: string;

  @IsOptional()
  @IsUUID('4')
  farmId?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(2000)
  description: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  severity?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsBoolean()
  selfAssign?: boolean;
}
