import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsDateString,
  Min,
  MaxLength,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
  Matches,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { FeedingSession, FeedingMethod, FeedingStatus } from '@prisma/client';
import { NotBlank, TIME_OF_DAY, ToNumber } from '../../../common/validation.js';

export class SingleSessionFeedingLogDto {
  @IsEnum(FeedingSession)
  @IsNotEmpty()
  feedingSession: FeedingSession;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @Matches(TIME_OF_DAY, { message: 'Giờ cho ăn phải theo định dạng HH:mm' })
  feedingTime: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  feedProductId: string;

  @ToNumber()
  @IsNumber()
  @Min(0, { message: 'Feed amount must be greater than or equal to zero' })
  @Max(999999.99, { message: 'Feed amount is too large' })
  feedAmount: number;

  @IsEnum(FeedingMethod)
  @IsNotEmpty()
  feedingMethod: FeedingMethod;

  @IsEnum(FeedingStatus)
  @IsNotEmpty()
  feedingStatus: FeedingStatus;

  @IsString()
  @IsOptional()
  @MaxLength(500, { message: 'Note cannot exceed 500 characters' })
  note?: string;
}

export class CreateDailyFeedingLogDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  farmId: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  pondId: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty()
  cropId: string;

  @IsDateString({ strict: true })
  @IsNotEmpty()
  feedingDate: string;

  @ValidateNested({ each: true })
  @Type(() => SingleSessionFeedingLogDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  sessions: SingleSessionFeedingLogDto[];
}
