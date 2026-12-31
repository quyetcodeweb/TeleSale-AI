import { Controller, Get, Module } from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse, ApiProperty } from "@nestjs/swagger";
class Appointment {
  @ApiProperty() time!: string;
  @ApiProperty() title!: string;
  @ApiProperty() detail!: string;
  @ApiProperty() done!: boolean;
}
class Demo {
  @ApiProperty() leads!: number;
  @ApiProperty() visits!: number;
  @ApiProperty() pending!: number;
  @ApiProperty({ type: [Appointment] }) appointments!: Appointment[];
}
@Controller("dashboard")
@ApiCookieAuth()
class DashboardController {
  @Get()
  @ApiOkResponse({ type: Demo })
  summary(): Demo {
    return {
      leads: 8,
      visits: 12,
      pending: 3,
      appointments: [
        {
          time: "08:30",
          title: "Gọi lại khách mẫu 01",
          detail: "Xác nhận nhu cầu Internet gia đình",
          done: true,
        },
        {
          time: "09:45",
          title: "Tư vấn gói dịch vụ",
          detail: "Khách mẫu 02 · Làm việc tại nhà",
          done: true,
        },
        {
          time: "11:00",
          title: "Khảo sát khu vực A",
          detail: "Cụm điểm mẫu A · 4 lượt ghé",
          done: true,
        },
        {
          time: "14:00",
          title: "Hẹn tư vấn trực tiếp",
          detail: "Khách mẫu 03 · Nâng cấp Wi-Fi",
          done: false,
        },
        {
          time: "15:30",
          title: "Khảo sát khu vực B",
          detail: "Cụm điểm mẫu B · 3 lượt ghé",
          done: false,
        },
        {
          time: "17:00",
          title: "Gọi lại khách mẫu 04",
          detail: "Trao đổi về thời gian lắp đặt",
          done: false,
        },
      ],
    };
  }
}
@Module({ controllers: [DashboardController] })
export class DashboardModule {}
