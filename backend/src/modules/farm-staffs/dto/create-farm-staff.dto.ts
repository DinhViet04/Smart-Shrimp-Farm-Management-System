import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Role } from '@prisma/client';
import { NotBlank } from '../../../common/validation.js';

export class CreateFarmStaffDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  farmId: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  userId: string;

  @IsEnum(Role)
  role: Role;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
