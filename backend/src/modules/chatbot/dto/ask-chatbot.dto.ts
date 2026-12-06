import { IsString, IsNotEmpty, IsOptional, IsArray, IsObject, IsIn } from 'class-validator';

export class AskChatbotDto {
  @IsString()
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
  @IsOptional()
  history?: Array<{ sender: 'user' | 'ai'; text: string }>;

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
