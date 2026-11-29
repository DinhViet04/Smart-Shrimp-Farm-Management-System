import { IsUUID } from 'class-validator';

export class TransferFounderDto {
  @IsUUID('4', { message: 'Người nhận không hợp lệ' })
  newFounderId: string;
}
