import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class ReopenIncidentDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}
