import {
  IsUUID,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  Max,
  IsNotEmpty,
} from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

/**
 * DTO for creating a new water quality record.
 * Validation ranges match the business rules defined in FE-23.
 */
export class CreateWaterQualityDto {
  /** ID of the pond this measurement belongs to */
  @IsString({ message: 'pondId phải là chuỗi hợp lệ' })
  @IsNotEmpty()
  @NotBlank()
  pondId: string;

  /** ISO 8601 timestamp of when the measurement was taken */
  @IsDateString(
    { strict: true },
    { message: 'recordTime phải là chuỗi ngày/giờ hợp lệ (ISO 8601)' },
  )
  recordTime: string;

  /** Water temperature in °C — valid range: 15–38 */
  @IsNumber({}, { message: 'Nhiệt độ phải là số' })
  @Min(15, { message: 'Nhiệt độ chỉ chấp nhận trong khoảng 15°C – 38°C' })
  @Max(38, { message: 'Nhiệt độ chỉ chấp nhận trong khoảng 15°C – 38°C' })
  temperature: number;

  /** pH level — valid range: 5.5–10 */
  @IsNumber({}, { message: 'pH phải là số' })
  @Min(5.5, { message: 'pH chỉ chấp nhận trong khoảng 5,5 – 10,0' })
  @Max(10, { message: 'pH chỉ chấp nhận trong khoảng 5,5 – 10,0' })
  ph: number;

  /** Dissolved Oxygen in mg/L — valid range: 0–20 */
  @IsNumber({}, { message: 'Oxy hòa tan phải là số' })
  @Min(0, { message: 'Oxy hòa tan không được âm' })
  @Max(20, { message: 'Oxy hòa tan tối đa là 20 mg/L' })
  dissolvedOxygen: number;

  /** Salinity in ppt — valid range: 0–45 */
  @IsNumber({}, { message: 'Độ mặn phải là số' })
  @Min(0, { message: 'Độ mặn chỉ chấp nhận trong khoảng 0‰ – 45‰' })
  @Max(45, { message: 'Độ mặn chỉ chấp nhận trong khoảng 0‰ – 45‰' })
  salinity: number;

  /** Alkalinity in mg/L — valid range: 20–350 */
  @IsNumber({}, { message: 'Độ kiềm phải là số' })
  @Min(20, { message: 'Độ kiềm chỉ chấp nhận trong khoảng 20 – 350 mg/L' })
  @Max(350, { message: 'Độ kiềm chỉ chấp nhận trong khoảng 20 – 350 mg/L' })
  alkalinity: number;

  /** Ammonia (NH3) in mg/L — must be >= 0 */
  @IsNumber({}, { message: 'NH3 phải là số' })
  @Min(0, { message: 'NH3 chỉ chấp nhận trong khoảng 0 – 5,0 mg/L' })
  @Max(5, { message: 'NH3 chỉ chấp nhận trong khoảng 0 – 5,0 mg/L' })
  nh3: number;

  /** Hydrogen Sulfide (H2S) in mg/L — must be >= 0 */
  @IsOptional()
  @IsNumber({}, { message: 'H2S phải là số' })
  @Min(0, { message: 'H2S chỉ chấp nhận trong khoảng 0 – 2,0 mg/L' })
  @Max(2, { message: 'H2S chỉ chấp nhận trong khoảng 0 – 2,0 mg/L' })
  h2s?: number;

  /** Nitrite (NO2) in mg/L — optional for legacy support */
  @IsOptional()
  @IsNumber({}, { message: 'NO2 phải là số' })
  @Min(0, { message: 'NO2 không được âm' })
  @Max(999.999, { message: 'NO2 vượt giới hạn lưu trữ (999.999)' })
  no2?: number;

  /** Water transparency in cm — must be >= 0 */
  @IsNumber({}, { message: 'Độ trong phải là số' })
  @Min(5, { message: 'Độ trong chỉ chấp nhận trong khoảng 5 cm – 100 cm' })
  @Max(100, { message: 'Độ trong chỉ chấp nhận trong khoảng 5 cm – 100 cm' })
  transparency: number;

  /** Water color (e.g., Xanh lục, Xanh vỏ đậu, Màu nâu nhạt...) */
  @IsOptional()
  @IsString({ message: 'Màu nước phải là chuỗi ký tự' })
  waterColor?: string;

  /** Optional observation note */
  @IsOptional()
  @IsString({ message: 'Ghi chú phải là chuỗi ký tự' })
  note?: string;

  /** Optional snapshot of weather data at the time of recording */
  @IsOptional()
  weatherData?: any;
}
