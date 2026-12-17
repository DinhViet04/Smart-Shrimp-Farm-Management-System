import {
  IsString,
  IsInt,
  IsOptional,
  IsDateString,
  Min,
  IsNotEmpty,
  Max,
  MaxLength,
} from 'class-validator';
import { INT32_MAX, NotBlank } from '../../../common/validation.js';

export class CreateMortalityLogDto {
  @IsString()
  @IsNotEmpty()
  @NotBlank()
  cropId: string;

  @IsInt()
  @Min(1, { message: 'Số lượng tôm chết phải lớn hơn 0' })
  @Max(INT32_MAX, { message: 'Số lượng tôm chết quá lớn' })
  deadQuantityPcs: number;

  @IsOptional()
  @IsDateString({ strict: true })
  recordedDate?: string;

  @IsOptional()
  @IsString()
  cause?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
