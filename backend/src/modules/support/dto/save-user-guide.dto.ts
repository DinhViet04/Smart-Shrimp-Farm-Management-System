import { UserGuideSection } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

function TrimText() {
  return Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

class GuideSourceDto {
  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  label: string;

  @TrimText()
  @IsString()
  @MaxLength(2048)
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    disallow_auth: true,
  })
  url: string;
}

export class SaveUserGuideDto {
  @IsEnum(UserGuideSection)
  section: UserGuideSection;

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title: string;

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  purpose: string;

  @TrimText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  screen?: string;

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  preparation: string;

  @Transform(({ value }) =>
    Array.isArray(value)
      ? value.map((step: unknown) =>
          typeof step === 'string' ? step.trim() : step,
        )
      : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1500, { each: true })
  steps: string[];

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  result: string;

  @TrimText()
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  problem?: string;

  @TrimText()
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  example?: string;

  @TrimText()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  destination?: string;

  @IsArray()
  @ArrayMaxSize(12)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => GuideSourceDto)
  sources: GuideSourceDto[];

  @IsInt()
  @Min(1)
  @Max(10000)
  position: number;

  @IsBoolean()
  published: boolean;
}

export class UpdateUserGuideDto extends SaveUserGuideDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;
}
