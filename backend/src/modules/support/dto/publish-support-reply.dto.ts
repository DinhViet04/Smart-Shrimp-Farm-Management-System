import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

function TrimText() {
  return Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

export class SupplementGuideDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  articleId: string;

  @IsISO8601({ strict: true })
  guideUpdatedAt: string;

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  content: string;
}

export class PublishSupportNewsDto {
  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title: string;

  @TrimText()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  content: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  guideArticleId?: string | null;
}
