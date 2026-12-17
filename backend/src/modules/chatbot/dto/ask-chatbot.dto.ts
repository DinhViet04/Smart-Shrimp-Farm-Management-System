import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

/** One earlier message of the conversation, sent back so the AI keeps the context. */
export class ChatHistoryMessageDto {
  @IsIn(['user', 'ai'])
  sender: 'user' | 'ai';

  /** May be empty: a message that only carried a file has no text. */
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null ? '' : value,
  )
  @IsString()
  @MaxLength(10000)
  text: string;
}

export class AskChatbotDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Câu hỏi không được để trống' })
  question: string;

  @IsString()
  @IsOptional()
  pondId?: string;

  @IsString()
  @IsOptional()
  farmId?: string;

  /** Ngữ cảnh chuyên môn của màn hình gọi AI (vd: màn hình điều trị sức khỏe tôm) */
  @IsOptional()
  @IsIn(['SHRIMP_TREATMENT'])
  mode?: 'SHRIMP_TREATMENT';

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChatHistoryMessageDto)
  @IsOptional()
  history?: ChatHistoryMessageDto[];

  @IsObject()
  @IsOptional()
  pendingAction?: {
    intent:
      | 'CREATE_FARM'
      | 'CREATE_POND'
      | 'CREATE_CROP'
      | 'IMPORT_INVENTORY'
      | 'RECORD_WATER_QUALITY';
    collectedData: Record<string, any>;
  };
}
