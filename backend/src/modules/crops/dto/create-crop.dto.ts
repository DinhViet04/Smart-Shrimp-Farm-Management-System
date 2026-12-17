import {
  IsDateString,
  IsInt,
  IsOptional,
  IsIn,
  Min,
  Max,
  IsNumber,
  IsArray,
  ValidateNested,
  IsString,
  IsNotEmpty,
} from 'class-validator';
import { Type } from 'class-transformer';
import { INT32_MAX, NotBlank } from '../../../common/validation.js';

export class GrowthMilestoneDto {
  @IsInt({ message: 'Mốc ngày nuôi phải là số nguyên' })
  @Min(1, { message: 'Mốc ngày nuôi phải lớn hơn 0' })
  day: number;

  @IsNumber({}, { message: 'Trọng lượng tôm phải là số hợp lệ' })
  @Min(0.01, { message: 'Trọng lượng tôm phải lớn hơn 0' })
  weight: number;
}

export class CreateCropDto {
  @IsString({ message: 'pondId phải là chuỗi hợp lệ' })
  @IsNotEmpty()
  @NotBlank()
  pondId: string;

  @IsDateString(
    { strict: true },
    { message: 'startDate phải là định dạng ngày hợp lệ (ISO 8601)' },
  )
  startDate: string;

  @IsInt({ message: 'Số lượng tôm thả phải là số nguyên' })
  @Min(1, { message: 'Số lượng tôm thả phải lớn hơn 0' })
  @Max(INT32_MAX, { message: 'Giá trị quá lớn' })
  initialShrimpCount: number;

  @IsOptional()
  @IsIn(['ACTIVE', 'HARVESTED', 'FAILED'], {
    message: 'Trạng thái phải là: ACTIVE, HARVESTED hoặc FAILED',
  })
  status?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Kích thước thu hoạch dự kiến phải là số' })
  @Min(1, { message: 'Kích thước thu hoạch dự kiến phải lớn hơn 0' })
  targetHarvestSize?: number;

  @IsOptional()
  @IsArray({ message: 'Danh sách mốc tăng trưởng phải là mảng' })
  @ValidateNested({ each: true })
  @Type(() => GrowthMilestoneDto)
  growthMilestones?: GrowthMilestoneDto[];

  @IsOptional()
  @IsNumber({}, { message: 'Tỷ lệ sống dự kiến phải là số' })
  @Min(0, { message: 'Tỷ lệ sống dự kiến không được nhỏ hơn 0%' })
  @Max(100, { message: 'Tỷ lệ sống dự kiến không được vượt quá 100%' })
  targetSurvivalRate?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Tổng lượng thức ăn dự kiến phải là số' })
  @Min(0, { message: 'Tổng lượng thức ăn dự kiến không được nhỏ hơn 0' })
  targetTotalFeedKg?: number;

  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'expectedHarvestDate phải là định dạng ngày hợp lệ (ISO 8601)' },
  )
  expectedHarvestDate?: string;

  @IsOptional()
  @IsInt({ message: 'Số ngày nuôi dự kiến phải là số nguyên' })
  @Min(1, { message: 'Số ngày nuôi dự kiến phải lớn hơn 0' })
  @Max(INT32_MAX, { message: 'Giá trị quá lớn' })
  expectedDurationDays?: number;

  @IsOptional()
  @IsIn(['NURSERY', 'COMMERCIAL'], {
    message:
      'Giai đoạn vụ nuôi phải là NURSERY (Ương dưỡng) hoặc COMMERCIAL (Nuôi thương phẩm)',
  })
  stage?: string;

  @IsOptional()
  @IsDateString(
    { strict: true },
    {
      message: 'expectedTransferDate phải là định dạng ngày hợp lệ (ISO 8601)',
    },
  )
  expectedTransferDate?: string;

  // Thông tin con giống & Chi phí giống ban đầu (kết nối thị trường Tép Bạc)
  @IsOptional()
  @IsNumber({}, { message: 'Đơn giá tôm giống phải là số' })
  @Min(0, { message: 'Đơn giá tôm giống không được nhỏ hơn 0' })
  seedUnitPrice?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Tổng chi phí con giống phải là số' })
  @Min(0, { message: 'Tổng chi phí con giống không được nhỏ hơn 0' })
  seedCost?: number;

  @IsOptional()
  @IsString({ message: 'Tên loại giống tôm phải là chuỗi' })
  seedType?: string;

  @IsOptional()
  @IsString({ message: 'Nguồn tham chiếu giá phải là chuỗi' })
  seedSource?: string;
}
