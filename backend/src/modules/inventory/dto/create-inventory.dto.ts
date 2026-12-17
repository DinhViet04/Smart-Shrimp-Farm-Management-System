import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsNumber,
  Min,
  IsOptional,
} from 'class-validator';

import { InventoryCategory } from '@prisma/client';
import { NotBlank, ToNumber } from '../../../common/validation.js';

export class CreateInventoryDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  itemName: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  farmId: string;

  @IsEnum(InventoryCategory)
  category: InventoryCategory;

  @IsNumber()
  @ToNumber()
  @Min(0)
  quantity: number;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  unit: string;

  @IsOptional()
  @IsString()
  packageType?: string;

  @IsOptional()
  @IsNumber()
  @ToNumber()
  @Min(0)
  packageQty?: number;

  @IsOptional()
  @IsNumber()
  @ToNumber()
  @Min(0)
  weightPerPkg?: number;

  @IsNumber()
  @ToNumber()
  @Min(0)
  minThreshold: number;

  @IsString()
  @IsOptional()
  supplierId?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  imageUrl?: string;

  @IsString()
  @IsOptional()
  shape?: string;

  @IsString()
  @IsOptional()
  sizeSpec?: string;

  @IsOptional()
  @IsNumber()
  @ToNumber()
  @Min(0)
  pricePerPackage?: number;
}
