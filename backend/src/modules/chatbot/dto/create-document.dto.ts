import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class CreateDocumentDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Tiêu đề tài liệu không được để trống' })
  title: string;

  @IsString()
  @IsOptional()
  category?: string;

  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Nội dung tài liệu không được để trống' })
  content: string;

  @IsString()
  @IsOptional()
  fileName?: string;

  @IsString()
  @IsOptional()
  fileType?: string;
}
