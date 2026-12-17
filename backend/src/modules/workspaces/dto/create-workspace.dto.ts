import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class CreateWorkspaceDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsUUID()
  ownerId: string;
}
