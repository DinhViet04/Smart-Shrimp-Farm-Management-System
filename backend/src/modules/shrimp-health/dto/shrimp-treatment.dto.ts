import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { NotBlank, ToNumber } from '../../../common/validation.js';

const HEALTH_STATUSES = [
  'NORMAL',
  'LETHARGIC',
  'EDGE_GATHERING',
  'LOSS_OF_APPETITE',
];

/** Thuốc / hóa chất xuất kho cho 1 đợt điều trị */
export class TreatmentMedicineDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  inventoryId: string;

  @IsNumber()
  @Min(0.0001, { message: 'Liều lượng phải lớn hơn 0' })
  quantity: number;
}

/** Ghi nhận 1 đợt điều trị (Đợt 1, 2, 3...) */
export class CreateTreatmentStepDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Vui lòng nhập biện pháp điều trị' })
  @MaxLength(10000)
  treatment: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  observation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  result?: string;

  /** Đánh giá lại tình trạng tôm sau đợt này (tùy chọn) */
  @IsOptional()
  @IsIn(HEALTH_STATUSES)
  healthStatus?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  affectedPercentage?: number;

  /** Mỗi đợt điều trị bắt buộc dùng ít nhất 1 thuốc/hóa chất từ kho */
  @IsArray({ message: 'Đợt điều trị phải có ít nhất 1 thuốc/hóa chất từ kho' })
  @ArrayMinSize(1, {
    message: 'Đợt điều trị phải có ít nhất 1 thuốc/hóa chất từ kho',
  })
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => TreatmentMedicineDto)
  medicines: TreatmentMedicineDto[];
}

/** Xác nhận tôm đã hết bệnh — hoàn tất ca (có thể kèm đợt điều trị cuối) */
export class CompleteTreatmentDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({
    message: 'Vui lòng nhập đánh giá xác nhận tôm đã hết bệnh',
  })
  @MaxLength(2000)
  resultNote: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  treatment?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => TreatmentMedicineDto)
  medicines?: TreatmentMedicineDto[];
}

export class ReopenTreatmentDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Vui lòng nhập lý do mở lại' })
  @MaxLength(1000)
  reason: string;
}

export class GetTreatmentCasesDto {
  /** ACTIVE = OPEN + TREATING (cần điều trị); RECOVERED = lịch sử */
  @IsOptional()
  @IsIn(['ACTIVE', 'OPEN', 'TREATING', 'RECOVERED'])
  status?: string;

  @IsOptional()
  @IsString()
  farmId?: string;

  @IsOptional()
  @IsString()
  pondId?: string;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @ToNumber()
  @IsInt()
  @Min(1)
  @Max(200)
  size?: number;
}
